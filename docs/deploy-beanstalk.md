# Deploy: the catalog and user-auth on Elastic Beanstalk

Elastic Beanstalk runs the catalog and user-auth, each in its own environment with one EC2 instance that it creates and looks after. Both keep their data on `catalog-db`, the RDS database from [deploy.md](deploy.md): the catalog in its `catalog` database and user-auth in an `auth` database. Everything is in Asia Pacific (Mumbai), `ap-south-1`.

| Part | Choice |
| --- | --- |
| Platform | Node.js 24 running on 64bit Amazon Linux 2023 |
| Environments | `catalog-env` and `auth-env`, each a web server with a single instance, an Elastic IP and no load balancer |
| Instance | t4g.micro (arm64) |
| Start | `Procfile`: `web: npm start`, which runs `npm run start:prod -w apps/$APP`. The environment property `APP` names the app |
| Port | nginx takes port 80 and passes requests to the port in `PORT`, which Elastic Beanstalk sets |
| Database | `catalog-db`, reached through the security group `ec2-rds-1` |

## What a deploy does

Elastic Beanstalk unzips the bundle and runs `.platform/hooks/prebuild/rds-ca.sh`, which downloads Amazon's RDS certificate bundle to `/etc/pki/tls/certs/rds-global-bundle.pem`. Then it runs `npm install` without dev dependencies and starts the `web` line of the `Procfile`. The Node.js platform does not build TypeScript, so the bundle carries both built apps, in `apps/catalog/dist` and `apps/user-auth/dist`, and the built shared code in `libs/common/dist`. Both environments run the same bundle.

When each app starts, it runs the migrations its database has not had yet. A version that adds tables needs no extra step.

## 1. Start the database

RDS → Databases → `catalog-db`. If its status is Stopped: Actions → Start, and wait for Available. If it does not exist yet, create and seed it with [deploy.md](deploy.md) first.

## 2. Build the bundle

On the Mac, in the repository, on an up-to-date `main`:

```bash
npm run build -w apps/catalog -w apps/user-auth
git archive --format=zip -o ~/Downloads/capstone-eb.zip HEAD
zip -qr ~/Downloads/capstone-eb.zip apps/catalog/dist apps/user-auth/dist libs/common/dist
```

`git archive` packs only committed files, so `.env` stays out. The bundle is about 195 KB.

## 3. Create the catalog environment

Elastic Beanstalk → Create application.

Configure environment:

- Web server environment. Application name `capstone`, environment name `catalog-env`.
- Platform Node.js, platform branch Node.js 24 running on 64bit Amazon Linux 2023, the recommended version.
- Application code: Upload your code, version label `day-224`, Local file → `capstone-eb.zip`.
- Presets: Single instance.

Configure service access:

- Service role: Create role → AWS service, use case Elastic Beanstalk – Environment → Next → Next → role name `aws-elasticbeanstalk-service-role` → Create role. Back here, refresh the list and choose it.
- EC2 instance profile: Create role → AWS service, use case Elastic Beanstalk – Compute → Next → Next → role name `aws-elasticbeanstalk-ec2-role` → Create role. Refresh the list and choose it.
- EC2 key pair: leave empty.

Set up networking, database, and tags: skip. The environment goes into the default VPC, where `catalog-db` is.

Configure instance traffic and scaling:

- EC2 security groups: tick `ec2-rds-1`. `catalog-db` accepts port 5432 only from this group. Elastic Beanstalk adds its own group that opens port 80.
- Capacity: environment type Single instance, architecture arm64, instance types `t4g.micro` only.

Configure updates, monitoring, and logging:

- Monitoring: health reporting Enhanced. Under Health monitoring rule customization, turn on Ignore application 4xx. Bots trying random paths get 404 and writes without a token get 401; neither means the catalog is down, but both would pull the health away from Ok.
- Environment properties, each with source Plain text:

| Name | Value |
| --- | --- |
| `APP` | `catalog` |
| `DATABASE_URL` | `postgres://postgres:<password>@<rds-endpoint>:5432/catalog` |
| `PGSSLMODE` | `verify-full` |
| `NODE_EXTRA_CA_CERTS` | `/etc/pki/tls/certs/rds-global-bundle.pem` |
| `PRODUCT_SOURCE` | `db` |

Values may use only letters, digits, spaces and `_ . : / = + \ - @ ' "`, so the SSL settings cannot follow a `?` in `DATABASE_URL` as they do on EC2. node-postgres reads `PGSSLMODE` instead, and `verify-full` checks the certificate and the endpoint's name. `NODE_EXTRA_CA_CERTS` makes Node trust Amazon's RDS certificates. Anyone who can open the environment's configuration can read the password.

Review → Submit. Creating the environment takes about 5 minutes.

## 4. Check the catalog

- The environment page shows Health Ok.
- Open `http://<catalog-domain>/products`, where `<catalog-domain>` is the Domain on the `catalog-env` page. The answer lists the 4 products seeded on Day 221, with `"totalElements":4`. The Domain link itself opens `/`, which the catalog answers with 404.

If the health is not Ok: Logs → Request logs → Last 100 lines. The deploy steps are in `eb-engine.log` and the app's own output is in the `web` log.

## 5. Prepare the user-auth database

user-auth keeps its users, roles, sessions and sign-in data in its own database, `auth`. Only the security group `ec2-rds-1` can reach `catalog-db`, so this runs on the instance from [deploy.md](deploy.md). If that instance was terminated, launch it again with deploy.md steps 1, 2, 4 and 5, choosing the existing key pair `capstone-key` and security group `catalog-ec2`, and step 6 up to `npm run migrate -w apps/catalog`. Then give it the group: EC2 → Instances → `catalog` → Actions → Security → Change security groups → add `ec2-rds-1` → Save.

On the instance:

```bash
cd ~/capstone
cat >> .env <<'EOF'
USER_AUTH_DATABASE_URL="postgres://postgres:<password>@<rds-endpoint>:5432/auth?sslmode=verify-full&sslrootcert=/home/ec2-user/global-bundle.pem"
EOF
npm run typeorm -w apps/catalog -- query "CREATE DATABASE auth" -d dist/data-source.js
npm run build -w apps/user-auth
```

The `auth` database starts empty. user-auth creates its tables and the roles CUSTOMER and ADMIN itself when it first starts, in step 6. The build is for step 8, which runs SQL with user-auth's settings.

## 6. Create the user-auth environment

Elastic Beanstalk → Applications → `capstone` → Create new environment. Everything is as in step 3 except:

- Environment name `auth-env`. Domain: a free name such as `capstone-auth` → Check Availability. The environment's address is then `http://<name>.ap-south-1.elasticbeanstalk.com`, and `<auth-domain>` below stands for its host name.
- Application code: Existing version → `day-224`.
- Service access: choose `aws-elasticbeanstalk-service-role` and `aws-elasticbeanstalk-ec2-role`, made in step 3.
- Environment properties, each with source Plain text:

| Name | Value |
| --- | --- |
| `APP` | `user-auth` |
| `USER_AUTH_DATABASE_URL` | `postgres://postgres:<password>@<rds-endpoint>:5432/auth` |
| `PGSSLMODE` | `verify-full` |
| `NODE_EXTRA_CA_CERTS` | `/etc/pki/tls/certs/rds-global-bundle.pem` |
| `USER_AUTH_URL` | `http://<auth-domain>` |
| `CATALOG_URL` | `http://<catalog-domain>` |
| `OIDC_JWKS` | a new signing key, made below |
| `OIDC_COOKIE_KEY` | the output of `openssl rand -hex 32` |
| `OIDC_CLIENT_SECRET` | another `openssl rand -hex 32` |
| `CSRF_SECRET` | another `openssl rand -hex 32` |
| `JWT_SECRET` | another `openssl rand -hex 32` |

Make the secrets new for AWS instead of copying them from `.env`. For `OIDC_JWKS`, run this on the Mac:

```bash
node -e "const { privateKey } = require('node:crypto').generateKeyPairSync('rsa', { modulusLength: 2048 }); console.log(Buffer.from(JSON.stringify({ keys: [privateKey.export({ format: 'jwk' })] })).toString('base64'))"
```

It prints the key set as base64, because a value cannot hold the braces, brackets and commas of JSON. user-auth decodes it when it starts. All the properties together come to about 2.8 KB of the 4,096 bytes Elastic Beanstalk allows.

user-auth writes `USER_AUTH_URL` followed by `/oidc` into each access token as its issuer, and `CATALOG_URL` as its audience. The catalog accepts a token only if both match its own values exactly, so write both without a trailing slash.

Google sign-in stays off: Google accepts plain `http` redirect addresses only for `localhost`, and these environments have no HTTPS. The Sign in with Google link on the sign-in page fails; email and password work.

Review → Submit.

## 7. Point the catalog at user-auth

`catalog-env` → Configuration → Updates, monitoring, and logging → Edit → Runtime environment variables. Add environment variable, source Plain text, for each:

| Name | Value |
| --- | --- |
| `USER_AUTH_URL` | `http://<auth-domain>` |
| `CATALOG_URL` | `http://<catalog-domain>` |

Apply. The catalog restarts and from then on checks the token on each write request with the public keys at `http://<auth-domain>/oidc/jwks`.

## 8. Make an admin

Signup gives the role CUSTOMER; ADMIN is given only in the database. On the Mac, with a test password of 8 to 72 letters and digits:

```bash
curl -i -X POST http://<auth-domain>/auth/signup -H 'content-type: application/json' -d '{"email":"admin@example.com","password":"<password>"}'
```

The answer is `201` with the new user's id. The environments have no HTTPS, so the password crosses the internet unencrypted: use one that is not used anywhere else.

On the instance from step 5:

```bash
cd ~/capstone
cat > ~/admin.sql <<'EOF'
INSERT INTO user_roles ("userId", "roleId")
SELECT u.id, r.id FROM users u, roles r
WHERE u.email = 'admin@example.com' AND r.name = 'ADMIN';
EOF
npm run typeorm -w apps/user-auth -- query "$(cat ~/admin.sql)" -d dist/data-source.js
```

## 9. Check a sign-in

user-auth registers the client `test-client` each time it starts, with `OIDC_CLIENT_SECRET` as its secret and Postman's callback as its only redirect address. In Postman, open a new request → Authorization → Auth Type OAuth 2.0 → Configure New Token:

| Field | Value |
| --- | --- |
| Grant type | Authorization Code |
| Callback URL | `https://oauth.pstmn.io/v1/callback`, with Authorize using browser left unticked |
| Auth URL | `http://<auth-domain>/oidc/auth` |
| Access Token URL | `http://<auth-domain>/oidc/token` |
| Client ID | `test-client` |
| Client Secret | the `OIDC_CLIENT_SECRET` value |
| Scope | `openid` |
| Client Authentication | Send as Basic Auth header |

Get New Access Token. Postman opens user-auth's sign-in page in its own window; sign in as the admin. Back in Postman, copy the access token, not the ID token. In the collection from `docs/api/products.postman_collection.json`, set the variable `baseUrl` to `http://<catalog-domain>` and `token` to the access token, then send Create product. The answer is `201` with the new product: a token from user-auth on Elastic Beanstalk works on the catalog on Elastic Beanstalk. Sent without a token, the same request gets 401.

## 10. Check who can reach the database

After step 8 the instance from step 5 is no longer needed. Terminate it and release its Elastic IP, as in [deploy.md](deploy.md). Then only the two environments' instances are in `ec2-rds-1`.

The security group rules:

| Security group | Attached to | Rule | Port | Who may connect |
| --- | --- | --- | --- | --- |
| `rds-ec2-1` | `catalog-db` | Inbound | 5432 | Instances in `ec2-rds-1` |
| `ec2-rds-1` | The instances of `catalog-env` and `auth-env` | Outbound | 5432 | These instances, to `rds-ec2-1` |
| The group Elastic Beanstalk made for the environment | That environment's instance | Inbound | 80 | Anyone on the internet |

Check them in the console:

- RDS → Databases → `catalog-db` → Connectivity & security: Publicly accessible No, and VPC security groups shows only `rds-ec2-1`. If `default` is there too, remove it: Modify → Connectivity → Security group → remove `default` → Continue → Apply immediately → Modify DB instance.
- EC2 → Security Groups → `rds-ec2-1` → Inbound rules: one rule, port 5432, with `ec2-rds-1` as the source.
- EC2 → Instances → each environment's instance → Security: `ec2-rds-1` and the group Elastic Beanstalk made. One AWS page says that group also opens SSH (22) to the internet; another mentions only port 80. If its inbound rules have a port 22 rule, add it to the table.

On the Mac:

```bash
nc -vz -G 5 <rds-endpoint> 5432
```

It fails with `Operation timed out` after 5 seconds: `catalog-db` has no public address, so the laptop cannot reach it. Then repeat steps 4 and 9. The products still load, and an admin's token still creates a product.

## Deploy a new version

Build the bundle again (step 2). On the `catalog-env` page: Upload and deploy → Choose file → a new version label → Deploy. Then Applications → `capstone` → Application versions → tick the new version → Actions → Deploy → `auth-env` → Deploy.

Each app runs its new migrations as it starts. If one fails, all of them are rolled back and the app does not start, so the health drops from Ok. Deploy the previous version again to recover.

## Screenshots

To save in `docs/deploy/`, with the account name and ID cropped out:

1. `beanstalk-health.png`: the `catalog-env` page with Health Ok, the platform and the running version.
2. `beanstalk-products.png`: the browser at `http://<catalog-domain>/products`.
3. `beanstalk-auth-health.png`: the `auth-env` page with Health Ok.
4. `beanstalk-create-product.png`: Postman after Create product to `http://<catalog-domain>/products`, with the `201` answer.
5. `security-groups.png`: the inbound rules of `rds-ec2-1` from step 10, with port 5432 from `ec2-rds-1`.

Keep the environment properties and the tokens out of every screenshot: they hold the database password and the secrets.

## Cost

Elastic Beanstalk adds no charge of its own. On-demand prices in Mumbai from the AWS price list, 11 Dec 2026:

| What | Price |
| --- | --- |
| EC2 t4g.micro, one per environment | $0.0056 an hour |
| Elastic IP, one per environment | $0.005 an hour |
| RDS db.t4g.micro, from deploy.md | $0.021 an hour |

With both environments and the database running, that is about $1.01 a day, plus the disks and small amounts for S3 and CloudWatch. The instance from step 5 costs another $0.0106 an hour while it runs.

## Afterwards

Before stopping anything, save the screenshots, write the real URLs into [aws.md](aws.md) and note the bill so far (Billing and Cost Management → Bills). Then:

- On each environment's page: Actions → Terminate environment. This deletes its instance and its Elastic IP. The application `capstone` and its versions stay, so the environments can be created again under it with the settings from steps 3 and 6.
- If the instance from step 5 still runs, terminate it and release its Elastic IP, as in [deploy.md](deploy.md).
- Stop the database: RDS → `catalog-db` → Actions → Stop temporarily. RDS starts it again by itself after 7 days.
