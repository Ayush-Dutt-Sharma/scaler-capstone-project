# E-commerce backend

An online shopping backend built as Node.js microservices: accounts and login, product catalog and search, cart, orders, payments and e-mail notifications.

Capstone project for the Scaler Neovarsity backend module.

## Goal

Build the backend of an Amazon-style store the way larger systems are split: small apps that each own their data, talk over REST and Kafka, sit behind one gateway, and run on AWS.

## Apps

The apps are added one by one as the course goes on, so some of them don't exist yet.

| App | Port | Data | What it does |
|---|---|---|---|
| gateway | 3000 | – | One entry point that sends each request to the right app |
| user-auth | 3001 | PostgreSQL | Sign-up, login, sessions, JWTs, OAuth2 server |
| catalog | 3002 | PostgreSQL, Elasticsearch, Redis | Products and categories, search, cached product pages |
| cart | 3003 | MongoDB | The shopping cart and checkout |
| order | 3004 | PostgreSQL | Orders, their status and order history |
| payment | 3005 | PostgreSQL | Razorpay and Stripe payment links and webhooks |
| notification | 3006 | – | Reads Kafka events and sends e-mails |

## Stack

NestJS and TypeScript, PostgreSQL with TypeORM, MongoDB with Mongoose, Elasticsearch, Redis, Kafka, Jest, Docker Compose, AWS Elastic Beanstalk and RDS.

## Run it

You need Node 24 (the version is in `.nvmrc`) and Docker.

```bash
nvm use
npm install
```

Each app's start command is added here when the app is built.
