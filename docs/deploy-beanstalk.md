# Deploy: the catalog on Elastic Beanstalk

Elastic Beanstalk runs the catalog on one EC2 instance that it creates and looks after. The catalog reads its products from `catalog-db`, the RDS database from [deploy.md](deploy.md). Everything is in Asia Pacific (Mumbai), `ap-south-1`.

| Part | Choice |
| --- | --- |
| Platform | Node.js 24 running on 64bit Amazon Linux 2023 |
| Environment | Web server, single instance with an Elastic IP, no load balancer |
| Instance | t4g.micro (arm64) |
| Start | `Procfile`: `web: npm run start:prod -w apps/catalog` |
| Port | nginx takes port 80 and passes requests to the port in `PORT`, which Elastic Beanstalk sets |
| Database | `catalog-db`, reached through the security group `ec2-rds-1` |

## What a deploy does

Elastic Beanstalk unzips the bundle and runs `.platform/hooks/prebuild/rds-ca.sh`, which downloads Amazon's RDS certificate bundle to `/etc/pki/tls/certs/rds-global-bundle.pem`. Then it runs `npm install` without dev dependencies and starts the `web` line of the `Procfile`. The Node.js platform does not build TypeScript, so the bundle carries the built catalog in `apps/catalog/dist`.

## 1. Start the database

RDS → Databases → `catalog-db`. If its status is Stopped: Actions → Start, and wait for Available. If it does not exist yet, create and seed it with [deploy.md](deploy.md) first.

## 2. Build the bundle

On the Mac, in the repository, on an up-to-date `main`:

```bash
npm run build -w apps/catalog
git archive --format=zip -o ~/Downloads/catalog-eb.zip HEAD
zip -qr ~/Downloads/catalog-eb.zip apps/catalog/dist
```

`git archive` packs only committed files, so `.env` stays out. The bundle is about 150 KB.

## 3. Create the environment

Elastic Beanstalk → Create application.

Configure environment:

- Web server environment. Application name `capstone`, environment name `catalog-env`.
- Platform Node.js, platform branch Node.js 24 running on 64bit Amazon Linux 2023, the recommended version.
- Application code: Upload your code, version label `day-222`, Local file → `catalog-eb.zip`.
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
| `DATABASE_URL` | `postgres://postgres:<password>@<rds-endpoint>:5432/catalog` |
| `PGSSLMODE` | `verify-full` |
| `NODE_EXTRA_CA_CERTS` | `/etc/pki/tls/certs/rds-global-bundle.pem` |
| `PRODUCT_SOURCE` | `db` |

Values may use only letters, digits, spaces and `_ . : / = + \ - @ ' "`, so the SSL settings cannot follow a `?` in `DATABASE_URL` as they do on EC2. node-postgres reads `PGSSLMODE` instead, and `verify-full` checks the certificate and the endpoint's name. `NODE_EXTRA_CA_CERTS` makes Node trust Amazon's RDS certificates. Anyone who can open the environment's configuration can read the password.

Review → Submit. Creating the environment takes about 5 minutes.

## 4. Check

- The environment page shows Health Ok.
- Open `http://<domain>/products`, where `<domain>` is the Domain on the environment page. The answer lists the 4 products seeded on Day 221, with `"totalElements":4`. The Domain link itself opens `/`, which the catalog answers with 404.

If the health is not Ok: Logs → Request logs → Last 100 lines. The deploy steps are in `eb-engine.log` and the catalog's own output is in the `web` log.

## Deploy a new version

Build the bundle again (step 2). Then on the environment page: Upload and deploy → Choose file → a new version label → Deploy.

## Screenshots

To save in `docs/deploy/`, with the account name and ID cropped out:

1. `beanstalk-health.png`: the environment page with Health Ok, the platform and the running version.
2. `beanstalk-products.png`: the browser at `http://<domain>/products`.

Keep the environment properties out of every screenshot: `DATABASE_URL` holds the password.

## Cost

Elastic Beanstalk adds no charge of its own. On-demand prices in Mumbai from the AWS price list, 11 Dec 2026:

| What | Price |
| --- | --- |
| EC2 t4g.micro | $0.0056 an hour |
| The environment's Elastic IP | $0.005 an hour |
| RDS db.t4g.micro, from deploy.md | $0.021 an hour |

With the environment and the database running, that is about $0.76 a day, plus the disks and small amounts for S3 and CloudWatch.

## Afterwards

Day 223 adds user-auth next to this environment. If that will not happen the same day, once the screenshots are saved:

- Environment page → Actions → Terminate environment. This deletes its instance and its Elastic IP. The application `capstone` and its versions stay, so the environment can be created again under it with the settings from step 3.
- Stop the database: RDS → `catalog-db` → Actions → Stop temporarily. RDS starts it again by itself after 7 days.
