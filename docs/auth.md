# Login and tokens

## Authentication and authorization

- Authentication (AuthN) answers "who are you?". A user proves it with an e-mail and a password, or with a Google account, and gets a token. A missing, wrong or expired token gets 401 Unauthorized.
- Authorization (AuthZ) answers "what may you do?". Each app reads the roles in the token. A valid token without the needed role gets 403 Forbidden.

There are two roles: CUSTOMER, given at signup, and ADMIN, given only in the database, never through signup.

## Two kinds of token

| | Session token | Access token |
|---|---|---|
| Comes from | `POST /auth/login` | the OAuth2 sign-in on port 3001 |
| Accepted by | user-auth | catalog, cart, order and payment |
| Signed with | HS256 and `JWT_SECRET`, a secret only user-auth has | RS256 and a private key only user-auth has |
| Checked by | user-auth, which also looks up the session | each app itself, with user-auth's public key |
| Works for | one hour, or until logout | one hour, even after logout |

Both are JSON Web Tokens (JWT) with three parts, `header.payload.signature`. A changed payload no longer matches the signature, so no one can add a role to their own token. The payload is only base64url-encoded, not encrypted, so anyone can read it: it never holds a password.

Clients send a token with every call that needs one: `Authorization: Bearer <token>`.

Only user-auth knows `JWT_SECRET`, because sharing it would let any app make tokens. So the other apps can't check a session token themselves: they would have to ask user-auth on every call. For an access token they need only the public key, which can check a token but can't make one.

## The session token

`POST /auth/login` returns this token and also sets it as the cookie `token`. A request that relies on the cookie, and not on the `Authorization` header, needs a CSRF token too: see [CSRF](../README.md#csrf) in the README. The payload holds these claims:

| Claim | Meaning | Example |
|---|---|---|
| `sub` | the user's id (userId) | `"7"` |
| `email` | the user's e-mail | `"customer@example.com"` |
| `roles` | the user's roles | `["CUSTOMER"]` |
| `iat` | when the token was made, in seconds since 1970 | `1796817600` |
| `exp` | when it stops working: one hour after `iat` | `1796821200` |
| `jti` | a random id, so two logins in the same second still get different tokens | `"3f1b6c2e-8a4d-4e7f-9b1a-5c2d7e8f9a0b"` |

## The sessions table

Each `POST /auth/login` adds one row to user-auth's `sessions` table, so a user logged in on a phone and a laptop has two sessions.

| Column | Type | Meaning |
|---|---|---|
| `id` | integer, primary key | |
| `userId` | integer, foreign key to `users.id` | whose session it is |
| `tokenHash` | text, unique | SHA-256 of the token. The token itself is not stored, so a copy of this table can't be used to log in. |
| `status` | `ACTIVE` or `ENDED` | `POST /auth/logout` sets `ENDED` |
| `expiresAt` | timestamptz | the token's `exp` |
| `createdAt` | timestamptz | the login time |

A session token is valid only if its signature is right, its `exp` has not passed and its session is `ACTIVE`. So it stops working right after logout, even before its `exp`.

## The access token

user-auth is also an OAuth2 and OpenID Connect server. In OAuth2 terms, user-auth is the authorization server, the catalog, cart, order and payment apps are resource servers, and a web or mobile app is the client. The project has one client, `test-client`, for Postman and the commands in the README.

The client sends the user to the sign-in page. After the sign-in it gets a one-time code, and it sends this code with its client secret to get the access token. The payload holds these claims, and also `sub`, `client_id`, `iat`, `exp` and `jti`:

| Claim | Meaning | Example |
|---|---|---|
| `userId` | the user's id | `7` |
| `roles` | the user's roles when the token was made | `["CUSTOMER"]` |
| `iss` | who made the token: user-auth's address | `"http://localhost:3001/oidc"` |
| `aud` | who the token is for: the value of `CATALOG_URL`, which all four apps compare with their own | `"http://catalog:3002"` |

Each app checks the signature, `iss`, `aud` and `exp`. It gets the public keys from user-auth at `/oidc/jwks` and keeps them for 10 minutes, so most calls need no request to user-auth. If it needs the keys and user-auth does not answer, the client gets 502 Bad Gateway.

The cost: the apps don't notice a logout or a new role. The token keeps working, with its old roles, until its `exp`, so for one hour at most.

The sign-in page also has a link to sign in with Google. user-auth accepts only an e-mail that Google has verified. If no user has this e-mail yet, user-auth adds one with the role CUSTOMER and no password.

## Where each app checks tokens

| App | Routes that need a token | How it checks |
|---|---|---|
| user-auth | `POST /auth/logout`, `POST /auth/validate` | The session token: the signature with `JWT_SECRET`, the `exp` and the session |
| catalog | `POST /products`, and `PUT`, `PATCH` and `DELETE /products/:id`, ADMIN only. The `GET` routes and `POST /products/search` are open to everyone. | The access token, with the guard in `libs/common`, which then looks for ADMIN in the roles |
| cart, order | every route except the internal one below | The same guard. The user id comes from the token's `userId`, never from the URL or the body, so a customer sees only their own cart and orders. Only an ADMIN can set an order to `PAID`. |
| payment | every route except the webhooks | The same guard. Webhooks carry no token; the payment company's signature is checked instead. |
| gateway | – | Forwards the `Authorization` header unchanged |
| notification | – | Reads Kafka events |

The internal route is `PATCH /internal/orders/:id/paid` in the order app. The payment app calls it after a payment, with the shared `ORDER_SERVICE_KEY` in the `x-service-key` header instead of a token. `GET /health` and `GET /metrics` need no token in any app.

## Signup and login: the session token

```mermaid
sequenceDiagram
  actor client as Client
  participant ua as user-auth (3001)
  participant pg as user-auth PostgreSQL

  client->>ua: POST /auth/signup {email, password}
  ua->>pg: save the user with a bcrypt hash and role CUSTOMER
  ua-->>client: 201 {id, email}

  client->>ua: POST /auth/login {email, password}
  ua->>pg: find the user by e-mail
  alt no such user, or bcrypt.compare fails
    ua-->>client: 401
  else the password matches
    ua->>ua: sign a JWT {sub, email, roles, iat, exp, jti}
    ua->>pg: save a session (tokenHash, ACTIVE, expiresAt)
    ua-->>client: 200 {token}, also as a cookie
  end
```

## Sign-in and a catalog call: the access token

```mermaid
sequenceDiagram
  actor client as Client and browser
  participant ua as user-auth (3001)
  participant pg as user-auth PostgreSQL
  participant cat as catalog (3002)

  client->>ua: GET /oidc/auth with the client_id and redirect_uri
  ua-->>client: the sign-in page
  client->>ua: e-mail and password
  ua->>pg: find the user by e-mail
  alt no such user, or bcrypt.compare fails
    ua-->>client: 401 and the sign-in page again
  else the password matches
    ua-->>client: back to the redirect_uri with a one-time code
    client->>ua: POST /oidc/token with the code and the client secret
    ua->>pg: read the user's roles
    ua->>ua: sign an access token {userId, roles, iss, aud, exp}
    ua-->>client: 200 {access_token}
  end

  client->>cat: POST /products with Authorization: Bearer access_token
  opt no public keys yet, or older than 10 minutes
    cat->>ua: GET /oidc/jwks
    ua-->>cat: the public keys
  end
  cat->>cat: check the signature, iss, aud and exp
  alt a check fails
    cat-->>client: 401
  else no ADMIN in roles
    cat-->>client: 403
  else ADMIN
    cat-->>client: 201 with the new product
  end
```

Both diagrams leave out the gateway, which forwards the `/auth` and `/products` calls by path. The sign-in is not behind the gateway, so clients open it on port 3001. The second diagram also leaves out a few redirects inside user-auth.
