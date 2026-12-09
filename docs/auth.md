# Login and tokens

## Authentication and authorization

- Authentication (AuthN) answers "who are you?". A user proves it at login with e-mail and password and gets a token. A missing, wrong, expired or logged-out token gets 401 Unauthorized.
- Authorization (AuthZ) answers "what may you do?". Each app reads the roles in the token. A valid token without the needed role gets 403 Forbidden.

There are two roles: CUSTOMER, given at signup, and ADMIN, given only in the database, never through signup.

## The token

user-auth makes a JSON Web Token (JWT) at login. It has three parts, `header.payload.signature`, and the payload holds these claims:

| Claim | Meaning | Example |
|---|---|---|
| `sub` | the user's id (userId) | `"7"` |
| `email` | the user's e-mail | `"customer@example.com"` |
| `roles` | the user's roles | `["CUSTOMER"]` |
| `iat` | when the token was made, in seconds since 1970 | `1796817600` |
| `exp` | when it stops working: one hour after `iat` | `1796821200` |
| `jti` | a random id, so two logins in the same second still get different tokens | `"3f1b6c2e-8a4d-4e7f-9b1a-5c2d7e8f9a0b"` |

user-auth signs the token with HS256 and `JWT_SECRET`, a secret only user-auth has. A changed payload no longer matches the signature, so no one can add a role to their own token. The payload is only base64url-encoded, not encrypted, so anyone can read it: it never holds a password.

Clients send the token with every call that needs one: `Authorization: Bearer <token>`.

## The sessions table

Each login adds one row to user-auth's `sessions` table, so a user logged in on a phone and a laptop has two sessions.

| Column | Type | Meaning |
|---|---|---|
| `id` | integer, primary key | |
| `userId` | integer, foreign key to `users.id` | whose session it is |
| `tokenHash` | text, unique | SHA-256 of the token. The token itself is not stored, so a copy of this table can't be used to log in. |
| `status` | `ACTIVE` or `ENDED` | `POST /auth/logout` sets `ENDED` |
| `expiresAt` | timestamptz | the token's `exp` |
| `createdAt` | timestamptz | the login time |

A token is valid only if its signature is right, its `exp` has not passed and its session is `ACTIVE`. So a token stops working right after logout, even before its `exp`.

## Where each app checks tokens

| App | Routes that need a token | How it checks |
|---|---|---|
| user-auth | `POST /auth/logout`, `POST /auth/validate` | Itself: the signature with `JWT_SECRET`, the `exp` and the session |
| catalog | `POST`, `PUT`, `PATCH` and `DELETE /products`, ADMIN only. `GET` routes are open to everyone. | A guard calls `POST /auth/validate`, then looks for ADMIN in the roles |
| cart, order | every route | The same guard. The user id comes from the token's `sub`, never from the URL or the body, so a customer sees only their own cart and orders. |
| payment | every route except the webhooks | The same guard. Webhooks carry no token; the payment company's signature is checked instead. |
| gateway | – | Forwards the `Authorization` header unchanged |
| notification | – | Has no HTTP routes; it reads Kafka events |

Only user-auth knows `JWT_SECRET` (sharing it would let any app make tokens), so the other apps can't check a signature themselves and ask user-auth instead. That costs one extra request per call.

## Later: the OAuth2 server

- user-auth becomes an OAuth2 and OpenID Connect server and adds Google sign-in. In OAuth2 terms, user-auth is the authorization server, the other apps are resource servers, and the web or mobile app is the client.
- It signs tokens with a private key and publishes the public keys at its JWKS URL.
- The other apps then check the signature, `exp` and roles themselves with those public keys, with no call to user-auth, as `architecture.md` describes. The cost: a token keeps working after logout until its `exp`, so tokens stay short-lived.

## Signup, login and a catalog call

```mermaid
sequenceDiagram
  actor client as Client
  participant ua as user-auth (3001)
  participant pg as user-auth PostgreSQL
  participant cat as catalog (3002)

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
    ua-->>client: 200 {token}
  end

  client->>cat: POST /products with Authorization: Bearer token
  cat->>ua: POST /auth/validate with the same header
  ua->>ua: check the signature and exp
  ua->>pg: find the session by tokenHash
  alt bad signature, expired, or session ENDED
    ua-->>cat: 401
    cat-->>client: 401
  else valid
    ua-->>cat: 200 {sub, email, roles}
    alt no ADMIN in roles
      cat-->>client: 403
    else ADMIN
      cat-->>client: 201 with the new product
    end
  end
```

The gateway is left out: it only forwards each call by path.
