# E-commerce backend

An online shopping backend built as Node.js microservices: accounts and login, product catalog and search, cart, orders, payments and e-mail notifications.

Capstone project for the Scaler Neovarsity backend module. There is no shop website: apart from the sign-in page, everything is used through the API.

## Architecture

```mermaid
flowchart LR
  kafka{{"Kafka"}} --> notif["notification :3006"]
  notif --> mail["E-mail"]
  ord["order :3004"] --- orddb[("PostgreSQL")]
  ord -->|"prices"| cat["catalog :3002<br/>two copies"]
  cart["cart :3003"] -->|"checkout"| ord
  cart --- mongo[("MongoDB")]
  pay["payment :3005"] -->|"payment.succeeded"| kafka
  pay -->|"amount, mark PAID"| ord
  pay --- paydb[("PostgreSQL")]
  gw["gateway :3000"] --> ua["user-auth :3001"]
  gw --> ord
  gw --> pay
  gw --> cart
  gw --> cat
  psp["Razorpay, Stripe"] -->|"webhook"| pay
  ua --- uadb[("PostgreSQL")]
  ua -->|"user.signed-up"| kafka
  cat --- redis[("Redis")]
  cat --- es[("Elasticsearch")]
  cat --- catdb[("PostgreSQL")]
  client["Client"] -->|"sign-in page"| ua
  client --> gw
```

| App | Port | Data | What it does |
|---|---|---|---|
| gateway | 3000 | – | The entry point of the shop's API; sends each request to the right app |
| user-auth | 3001 | PostgreSQL | Sign-up, login, roles, and an OAuth2 server with its own sign-in page |
| catalog | 3002 | PostgreSQL, Elasticsearch, Redis | Products and categories, search, cached product pages |
| cart | 3003 | MongoDB | The shopping cart and checkout |
| order | 3004 | PostgreSQL | Orders, their status and the order history |
| payment | 3005 | PostgreSQL | Razorpay and Stripe payment links and webhooks |
| notification | 3006 | – | Reads Kafka events and sends e-mails |

Each app owns its data, and no app reads another app's database. An app calls another over HTTP when it needs an answer at once, and sends a Kafka event when it does not. The code that every app needs (token check, logs, metrics) is in `libs/common`. The requirements and use cases are in [docs/architecture.md](docs/architecture.md).

## Run it

You need Git and Docker with Compose. Give Docker about 4 GB of memory and 7 GB of disk space. The commands are for a macOS or Linux shell; on Windows, use WSL.

**1. Get the code**

```bash
git clone https://github.com/Ayush-Dutt-Sharma/scaler-capstone-project.git
cd scaler-capstone-project
```

**2. Write the settings file**

This makes `.env` with new random passwords and keys. If there is already an `.env`, it is left alone.

```bash
test -s .env || docker run --rm -i node:24-slim node < scripts/make-env.js > .env
```

**3. Start everything**

```bash
docker compose up -d --build
```

The first start takes the longest, because it downloads and builds the images. The apps create their own tables.

**4. Check it**

```bash
curl http://localhost:3000/products
```

The answer is an empty page: `{"content":[],"totalElements":0,"page":0,"size":10}`. If the connection is refused or the answer is a 504, the apps are still starting; try again after a few seconds. In the logs of a first start, `Unable to connect to the database. Retrying` and `Unknown topic or partition` are normal.

| Address | What is there |
|---|---|
| http://localhost:3000 | The shop's API, through the gateway |
| http://localhost:3001 | The sign-in page and the OAuth2 routes |
| http://localhost:3005 | The webhooks for Razorpay and Stripe |
| http://localhost:3030/d/apps | Grafana: requests per second and p95 latency of each app (95% of the requests are faster than this) |
| http://localhost:9090 | Prometheus |

Only Grafana and Prometheus have a start page to open in a browser. These addresses, and those of Elasticsearch, Kafka and Redis, work only on your own computer. PostgreSQL (ports 5432 to 5435) and MongoDB (27017) can also be reached from your local network, with the passwords in `.env`.

**5. Stop it**

```bash
docker compose down
```

This keeps the databases and the search index, but not the events still waiting in Kafka or the numbers in Prometheus. `docker compose down -v` deletes all the data. Do that before you make a new `.env`, because a database keeps the password it was created with.

### Settings that need your own account

The shop runs without these settings; the last column says what is missing then. Add them to `.env` and run `docker compose up -d` again. All the names are in `.env.example`.

| Names | Used for | Without them |
|---|---|---|
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay payment links and webhooks. Optional: `RAZORPAY_CALLBACK_URL`, the page the customer returns to after paying | `POST /payments` answers 502 |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe payment links and webhooks | `POST /payments` answers 502 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google. Its redirect address is `http://localhost:3001/interaction/google/callback` | Only e-mail and password work |
| `SMTP_URL`, `MAIL_FROM` | The welcome e-mail and the payment receipt | The e-mail is not sent, and the notification app logs the error |

The webhooks are `/webhooks/razorpay` and `/webhooks/stripe` on port 3005. Razorpay and Stripe can only reach them through a public address, for example a tunnel to that port.

## Try it

The shop starts empty, and only an admin can add products. These steps make one account that is both admin and customer. Run them in the project folder, in one terminal.

**1. Sign up, then make the account an admin**

```bash
curl http://localhost:3000/auth/signup -H 'content-type: application/json' \
  -d '{"email":"admin@example.com","password":"correct-horse"}'
```

```bash
docker compose exec -T user-auth-postgres sh -c 'psql -U $POSTGRES_USER $POSTGRES_DB' <<'EOF'
INSERT INTO user_roles ("userId", "roleId")
SELECT users.id, roles.id FROM users, roles
WHERE users.email = 'admin@example.com' AND roles.name = 'ADMIN';
EOF
```

**2. Get an access token**

The script does what a browser does: it opens the sign-in page, sends the e-mail and password, gets a one-time code, and swaps the code for a token. The token works for one hour. Run the block again for a new one.

```bash
TOKEN=$(sh scripts/get-token.sh admin@example.com correct-horse)
api() { curl -s -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' "$@"; echo; }
```

**3. Add a product**

```bash
api http://localhost:3000/products -d '{"title":"Silver ring","description":"A plain silver ring","price":25,"imageUrl":"https://example.com/ring.png","category":"jewellery"}'
```

The answer has the product's id, which is 1 for the first product. About a second later the search finds it, even with a typo:

```bash
api http://localhost:3000/products/search -d '{"query":"silvr"}'
```

**4. Buy it**

```bash
api http://localhost:3000/cart/items/1 -X PUT -d '{"quantity":2}'
api http://localhost:3000/cart/checkout -X POST
api http://localhost:3000/orders
```

**5. Pay for it**

With Razorpay test keys in `.env`, this answers with the address of the payment page. For Stripe, add `"gateway":"STRIPE"`. After the payment, the webhook marks the order as paid.

```bash
api http://localhost:3000/payments -d '{"orderId":1}'
```

Without keys, or when the webhook cannot reach your computer, an admin can mark the order as paid:

```bash
api http://localhost:3000/orders/1 -X PATCH -d '{"status":"PAID"}'
```

### Postman

[docs/api/products.postman_collection.json](docs/api/products.postman_collection.json) has 16 requests for the products API. Import it, and set the collection variable `token` to the token from step 2 (`echo $TOKEN`). `baseUrl` is already `http://localhost:3000`.

## API

All of these go through the gateway on port 3000.

| Route | Who can call it | What it does |
|---|---|---|
| `POST /auth/signup` | Anyone | Makes an account with the role CUSTOMER |
| `POST /auth/login` | Anyone | Gives a session token |
| `POST /auth/logout`, `POST /auth/validate` | Session token | Ends the session; says whose token it is |
| `GET /auth/csrf-token` | Anyone | Gives the CSRF token that goes with the login cookie |
| `GET /products` | Anyone | One page of products, with `page`, `size`, `sort`, `minPrice` and `maxPrice` |
| `GET /products/:id` | Anyone | One product |
| `GET /products/categories`, `GET /products/by-category` | Anyone | The categories; the products of each category |
| `GET /products/category/:name`, `GET /products/category/:name/titles` | Anyone | The products of one category; only their ids and titles |
| `POST /products/search` | Anyone | Finds products by `query`, `category` and price |
| `POST /products`, `PUT`, `PATCH` and `DELETE /products/:id` | Admin | Adds, changes and deletes products |
| `GET /cart`, `PUT` and `DELETE /cart/items/:productId` | Signed in | Shows and changes your cart |
| `POST /cart/checkout` | Signed in | Makes an order from your cart |
| `GET /orders`, `GET /orders/:id`, `POST /orders` | Signed in | Your orders; makes an order without a cart |
| `PATCH /orders/:id` | Signed in | Changes a `CREATED` order to `CANCELLED` (its owner) or `PAID` (an admin) |
| `POST /payments` | Signed in | Gives a payment link for your order |

Every app also has `GET /health` and `GET /metrics`.

## How it works

### Login and tokens

There are two kinds of token:

- `POST /auth/login` gives a session token and also sets it as a cookie. Only user-auth accepts it, for logout and for `/auth/validate`. The database keeps only a hash of it.
- The sign-in page on port 3001 gives an OAuth2 access token with the user's id and roles in it. The catalog, cart, order and payment apps accept only this one. They check its signature themselves with user-auth's public key, so they do not ask user-auth on every request.

[docs/auth.md](docs/auth.md) describes both tokens, the roles and the sessions table.

### CSRF

A CSRF attack works because a browser adds a site's cookies to a request even when another site starts it. The catalog, cart, order and payment apps read the token only from the `Authorization` header. A browser never adds that header by itself, so these apps need no CSRF protection.

user-auth also accepts the login cookie. A request that relies on the cookie must send the token from `GET /auth/csrf-token` in the `x-csrf-token` header, or the answer is 403.

### Kafka topics and consumer groups

| Topic | Key | Message | Sent by | E-mail |
|---|---|---|---|---|
| `user.signed-up` | User id | `id`, `email` | user-auth, when an account is made | Welcome |
| `payment.succeeded` | Order id | `orderId`, `amount` in paise, `email` | payment, when the payment company confirms the payment | Receipt |

There is one consumer group, `email-service`, and it belongs to the notification app. If that app is down, sign-ups and payments still work, and it reads the waiting events when it is back.

### Finding the apps without Eureka

With Eureka, each copy of an app registers itself with a central server, and the callers ask that server for an address. Here Docker Compose does this. Each app can be reached by its name in `docker-compose.yml`, for example `http://catalog:3002`, and Docker's DNS answers with the addresses of all the running copies. The gateway looks the name up for each request and takes the copies in turn. If a copy refuses the connection, the gateway tries another one.

This needs no extra server and no client library. To run three copies of the catalog instead of two:

```bash
docker compose up -d --scale catalog=3
```

Two things are missing compared with Eureka. Docker's DNS knows that a container is running, but not that the app in it still answers. And it works on one computer only.

## Tests

You need Node 24. Docker must be running, because the tests start their own PostgreSQL, MongoDB and Redis.

```bash
npm install
npm test
```

This runs the 144 tests of all the apps and prints the coverage of each app. For one app, run `npm run build -w libs/common` once, then for example `npm test -w apps/order`.

## Work on the code

Run `npm install` first. Then this runs the apps with npm, and only the databases and Kafka in Docker. Each app starts again when its code changes.

```bash
docker compose down
docker compose up -d postgres user-auth-postgres order-postgres cart-mongo payment-postgres elasticsearch kafka redis
npm run start:dev -w apps/catalog
```

Start each app you need in its own terminal: `apps/gateway`, `apps/user-auth`, `apps/cart` and so on. Do not mix them with apps from Compose: the two use different addresses, so one does not accept the other's tokens.

## Technology choices

| Choice | Why |
|---|---|
| NestJS and TypeScript on Node.js | Controllers, services, guards and injected classes work much like in Spring, so the ideas of the course carry over |
| PostgreSQL with TypeORM | Related rows, such as an order and its items, are saved together or not at all; migrations keep the table changes in git |
| MongoDB with Mongoose | A cart is one document per user, so each change is a single update with no joins |
| Elasticsearch | Finds other forms of a word and forgives typos, which SQL `LIKE` cannot do |
| Redis | Serves product pages from memory: 14,501 requests a second, against 4,960 without it |
| Kafka with Confluent's client | Sign-up and payment do not wait for an e-mail. The other well-known client, kafkajs, has had no stable release since February 2023 |
| oidc-provider, openid-client and jose | Ready-made OAuth2, OpenID Connect and JWT code, instead of writing it by hand |
| Razorpay and Stripe payment links | The customer pays on their pages, so no card data reaches this code |
| Prometheus, Grafana and Pino | Numbers for every app, and JSON logs with the same request ID in the gateway and the app behind it |
