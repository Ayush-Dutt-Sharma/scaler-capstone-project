# Requirements and high-level design

## Requirements

### Functional

| Area | The system must let... |
|---|---|
| Accounts | a customer sign up with e-mail and password or with Google, log in and out, and stay logged in through a session |
| Product catalog | anyone browse products by category and open one product; an admin add, change and delete products |
| Search | anyone search products by text, filter by category and price, and page and sort the results |
| Cart and checkout | a customer add products to a cart, change quantities, remove items and check out |
| Orders | a customer see each order with its items and status, and their order history |
| Payment | a customer pay for an order through Razorpay or Stripe; the order turns PAID only when the payment company confirms it |
| Notifications | the system e-mail a customer after sign-up and after a payment |

### Non-functional

- Security: passwords stored only as bcrypt hashes; JWTs that expire; admin routes checked by role; payment webhooks accepted only with a valid signature; secrets only in environment variables, never in git.
- Performance: product pages served from a Redis cache; search served by Elasticsearch instead of SQL `LIKE`.
- Scalability: each app runs and scales on its own; the gateway spreads requests over several copies of an app.
- Availability: if the notification app is down, sign-ups and payments still work; Kafka keeps the events until it is back.
- Reliability: the same webhook delivered twice changes nothing.
- Maintainability: one database per app, schema changes only through migrations, and tests for every app.

## Users and use cases

| User | Use cases |
|---|---|
| Visitor | Browse products, search, open a product, sign up |
| Customer | Everything a visitor can do, plus log in (password or Google), manage the cart, check out, pay, see orders, get e-mails |
| Admin | Add, change and delete products and categories |

## Apps and their data

Each app owns its database. No app reads another app's tables; it asks that app over REST or listens to its events.

| App | Port | Database | Owns |
|---|---|---|---|
| gateway | 3000 | – | Routing and load balancing |
| user-auth | 3001 | PostgreSQL | Users, roles, sessions, OAuth2 clients |
| catalog | 3002 | PostgreSQL, plus Elasticsearch and Redis | Products, categories, the search index, the product cache |
| cart | 3003 | MongoDB | One cart per user |
| order | 3004 | PostgreSQL | Orders and order items |
| payment | 3005 | PostgreSQL | Payments and processed webhook events |
| notification | 3006 | – | Nothing stored; it sends e-mails |

## How the apps talk

- REST: every client request goes to the gateway, which forwards it by path (`/auth`, `/products`, `/cart`, `/orders`, `/payments`). Apps also call each other over REST when they need an answer at once: the cart asks the order app to create an order at checkout, and the payment app reads the amount from the order app.
- Load balancing: Compose runs two copies of the catalog under one name, `catalog`. For each request the gateway looks the name up in Docker's DNS, gets the address of every running copy and takes the next one in turn. If a copy refuses the connection, the gateway tries the other.
- JWT: user-auth signs a token at login; every other app checks the signature and the roles in it without calling user-auth.
- Kafka: events that need no answer go through Kafka. user-auth publishes `user.signed-up` and payment publishes `payment.succeeded`; the notification app reads both and sends the e-mails.
- Webhooks: Razorpay and Stripe call the payment app when a payment changes; the payment app checks the signature, then has the order marked PAID.

## Diagram

```mermaid
flowchart LR
  client["Client"] --> gw["gateway :3000"]
  gw --> ua["user-auth :3001"]
  gw --> cat["catalog :3002"]
  gw --> cart["cart :3003"]
  gw --> ord["order :3004"]
  gw --> pay["payment :3005"]
  ua --- uadb[("PostgreSQL")]
  cat --- catdb[("PostgreSQL")]
  cat --- es[("Elasticsearch")]
  cat --- redis[("Redis")]
  cart --- mongo[("MongoDB")]
  ord --- orddb[("PostgreSQL")]
  pay --- paydb[("PostgreSQL")]
  cart -->|"checkout"| ord
  pay -->|"amount, mark PAID"| ord
  psp["Razorpay, Stripe"] -->|"webhook"| pay
  ua -->|"user.signed-up"| kafka{{"Kafka"}}
  pay -->|"payment.succeeded"| kafka
  kafka --> notif["notification :3006"]
  notif --> mail["E-mail"]
```
