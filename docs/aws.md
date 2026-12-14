# AWS deployment

The catalog and user-auth run on Elastic Beanstalk in Asia Pacific (Mumbai), `ap-south-1`, and keep their data on the RDS PostgreSQL instance `catalog-db`. [deploy.md](deploy.md) creates the database; [deploy-beanstalk.md](deploy-beanstalk.md) creates the environments and deploys new versions.

## Diagram

```mermaid
flowchart TB
  subgraph outside["Outside AWS"]
    mac["Mac: build and zip"]
    user["Browser or Postman"]
  end
  subgraph region["AWS, Asia Pacific (Mumbai), ap-south-1"]
    eb["Elastic Beanstalk<br/>application capstone"]
    s3[("S3: uploaded versions")]
    subgraph vpc["Default VPC, 172.31.0.0/16"]
      igw["Internet gateway"]
      subgraph public["Default subnets: public"]
        cat["catalog-env<br/>EC2 t4g.micro + Elastic IP<br/>nginx :80 → catalog"]
        ua["auth-env<br/>EC2 t4g.micro + Elastic IP<br/>nginx :80 → user-auth"]
      end
      subgraph private["Private subnets: no route to the internet gateway"]
        db[("catalog-db<br/>RDS PostgreSQL 18, db.t4g.micro<br/>databases catalog and auth<br/>no public address")]
      end
    end
  end
  mac -->|"upload a version"| eb
  eb -->|"keeps the zip"| s3
  eb -->|"deploys"| cat
  eb -->|"deploys"| ua
  user -->|"HTTP"| igw
  igw -->|"80, Elastic Beanstalk's group"| cat
  igw -->|"80, Elastic Beanstalk's group"| ua
  cat -->|"5432, from ec2-rds-1 to rds-ec2-1"| db
  ua -->|"5432, from ec2-rds-1 to rds-ec2-1"| db
  cat -->|"GET /oidc/jwks"| ua
```

The environments' instances are in the default subnets, which are public. deploy.md creates `catalog-db` with Connect to an EC2 compute resource, so RDS puts it in private subnets, creating them if the VPC has none, and sets Public access to No. Its security group lets in only the two environments' instances; the rules are in step 10 of [deploy-beanstalk.md](deploy-beanstalk.md).

## Deploy flow

1. On the Mac, build both apps and zip the committed code with their `dist` folders (deploy-beanstalk.md step 2).
2. Upload the zip to Elastic Beanstalk as a new version. Elastic Beanstalk keeps it in an S3 bucket.
3. Deploy the version to `catalog-env` and `auth-env`. On each instance Elastic Beanstalk runs `.platform/hooks/prebuild/rds-ca.sh`, which downloads Amazon's RDS certificates, then installs the dependencies without dev dependencies and runs the `Procfile`'s `npm start`, which starts the app named in `APP`.
4. The app runs any new migrations on its database, then listens on `PORT`. nginx passes requests on port 80 to it.

## URLs

`<catalog-domain>` and `<auth-domain>` are the Domain values on the environment pages. Write the real ones here once the environments run.

| App | Address | Try |
| --- | --- | --- |
| catalog | `http://<catalog-domain>` | `/products`, `/health` |
| user-auth | `http://<auth-domain>` | `/oidc/.well-known/openid-configuration`, `/oidc/jwks` |

## Environment variables

Names only: the values are secrets or addresses. On Elastic Beanstalk they are environment properties; locally they come from `.env`, whose template is `.env.example`.

| Name | Read by | What it is | On Elastic Beanstalk |
| --- | --- | --- | --- |
| `APP` | `npm start` | Which app to start: `catalog` or `user-auth` | Both environments |
| `PORT` | Both apps | The port to listen on | Set by Elastic Beanstalk |
| `DATABASE_URL` | catalog | Its database's address, user and password | `catalog-env` |
| `USER_AUTH_DATABASE_URL` | user-auth | The same for user-auth's database | `auth-env` |
| `PGSSLMODE` | node-postgres | `verify-full`: SSL, checking the certificate and the name | Both environments |
| `NODE_EXTRA_CA_CERTS` | Node | The file with Amazon's RDS certificates | Both environments |
| `PRODUCT_SOURCE` | catalog | `db` for PostgreSQL; `fakestore`, the default, for the FakeStore API | `catalog-env` |
| `USER_AUTH_URL` | Both apps | user-auth's address; with `/oidc` added it is the tokens' issuer | Both environments |
| `CATALOG_URL` | Both apps | The catalog's address; the tokens' audience | Both environments |
| `OIDC_JWKS` | user-auth | The private key that signs the tokens, as base64 | `auth-env` |
| `OIDC_COOKIE_KEY` | user-auth | Signs the sign-in cookies | `auth-env` |
| `OIDC_CLIENT_SECRET` | user-auth | The secret of the client `test-client` | `auth-env` |
| `CSRF_SECRET` | user-auth | Signs the CSRF tokens | `auth-env` |
| `JWT_SECRET` | user-auth | Signs the tokens from `/auth/login` | `auth-env` |
| `DB_LOGGING` | Both apps | `true` logs every SQL query | Not set |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | user-auth | Google sign-in | Not set: Google needs HTTPS for these addresses |

`.env.example` leaves out `PORT`, `USER_AUTH_URL` and `CATALOG_URL`: locally the catalog listens on 3002 and user-auth on 3001, and the two URLs default to `http://localhost:3001` and `http://localhost:3002`. It also has `POSTGRES_*` and `USER_AUTH_POSTGRES_*`, which Docker Compose uses for the two local databases.
