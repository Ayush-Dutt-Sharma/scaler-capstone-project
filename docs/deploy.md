# Deploy: EC2, RDS and an Elastic IP

The catalog runs on one EC2 instance with an Elastic IP and reads its products from PostgreSQL on RDS. Everything is in Asia Pacific (Mumbai), `ap-south-1`.

| Part | Choice |
| --- | --- |
| Database | RDS PostgreSQL 18, db.t4g.micro, Single-AZ, 20 GiB, not public |
| Server | EC2 t4g.micro, Amazon Linux 2023 (Arm), Node 24, catalog on port 3002 |
| Address | One Elastic IP on the instance |
| Firewall | EC2: port 22 from my IP, port 3002 from anywhere. RDS: port 5432 only from the instance |

## 1. Launch the instance

EC2 → Launch instance:

- Name `catalog`, Amazon Linux 2023, architecture 64-bit (Arm), instance type t4g.micro.
- Key pair: create `capstone-key` (RSA, .pem). The browser downloads `capstone-key.pem`.
- Network settings → Edit → create security group `catalog-ec2` with two inbound rules: SSH (22) from My IP, and Custom TCP 3002 from Anywhere (0.0.0.0/0).
- Storage: the default 8 GiB gp3.

## 2. Give it an Elastic IP

EC2 → Elastic IPs → Allocate Elastic IP address → Allocate. Then Actions → Associate Elastic IP address → instance `catalog` → Associate. The instance keeps this address after a stop and start.

## 3. Create the database

RDS → Create database:

- Standard create, PostgreSQL, the newest 18.x engine version (Docker Compose uses `postgres:18` too).
- Template: Free tier, or Dev/Test if Free tier is not offered. Then Single-AZ DB instance.
- DB instance identifier `catalog-db`, master username `postgres`, credentials management Self managed. Use a password of letters and digits only: other characters would need URL-encoding in `DATABASE_URL`.
- Instance class db.t4g.micro. Storage gp3, 20 GiB, storage autoscaling off.
- Connectivity: Connect to an EC2 compute resource → `catalog`. The console adds security group `ec2-rds-1` to the instance and `rds-ec2-1` to the database, so only the instance can reach port 5432. Public access: No.
- Monitoring: Enhanced Monitoring off.
- Additional configuration: initial database name `catalog`.

Creating it takes about 10 minutes. Then copy the endpoint from Connectivity & security.

## 4. Set up the instance

On the Mac:

```bash
chmod 400 ~/Downloads/capstone-key.pem
ssh -i ~/Downloads/capstone-key.pem ec2-user@<elastic-ip>
```

On the instance:

```bash
sudo dnf install -y nodejs24 nodejs24-npm
node -v
curl -sO https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

If `node -v` does not print v24, run `sudo alternatives --set node /usr/bin/node-24`.

## 5. Copy the code

The repository is private, so the instance gets a copy of `main` over SSH and needs no GitHub token. On the Mac, in the repository:

```bash
git fetch && git archive origin/main | ssh -i ~/Downloads/capstone-key.pem ec2-user@<elastic-ip> 'mkdir -p capstone && tar -x -C capstone'
```

## 6. Configure, migrate, seed and start

On the instance:

```bash
cd ~/capstone
npm ci --ignore-scripts
cat > .env <<'EOF'
DATABASE_URL="postgres://postgres:<password>@<rds-endpoint>:5432/catalog?sslmode=verify-full&sslrootcert=/home/ec2-user/global-bundle.pem"
PRODUCT_SOURCE=db
EOF
chmod 600 .env
npm run migrate -w apps/catalog
```

RDS for PostgreSQL 15 and later accepts only SSL connections by default. `sslmode=verify-full` with `sslrootcert` makes the app check the RDS certificate against Amazon's bundle and the endpoint's name.

Seed a few products:

```bash
cat > ~/seed.sql <<'EOF'
INSERT INTO category (name) VALUES ('electronics'), ('stationery'), ('clothing');
INSERT INTO product (title, description, price, "imageUrl", "categoryId")
SELECT p.title, p.description, p.price, p.image, c.id
FROM (VALUES
  ('Wireless mouse', 'Mouse with a USB receiver', 19.99, 'https://example.com/images/mouse.jpg', 'electronics'),
  ('USB-C charger', '65 W charger for laptops and phones', 34.50, 'https://example.com/images/charger.jpg', 'electronics'),
  ('A5 notebook', '200 ruled pages', 4.25, 'https://example.com/images/notebook.jpg', 'stationery'),
  ('Cotton T-shirt', 'Plain round-neck T-shirt', 9.99, 'https://example.com/images/tshirt.jpg', 'clothing')
) AS p(title, description, price, image, category)
JOIN category c ON c.name = p.category;
EOF
npm run typeorm -w apps/catalog -- query "$(cat ~/seed.sql)" -d dist/data-source.js
```

Start the catalog and check it on the instance:

```bash
nohup npm run start:prod -w apps/catalog > ~/catalog.log 2>&1 &
curl -s localhost:3002/products
```

## 7. Check from outside

Open `http://<elastic-ip>:3002/products` in a browser. The answer lists the 4 seeded products with `"totalElements":4`.

Only the read routes work here. The write routes verify tokens with keys from user-auth, which moves to AWS on Day 223.

## Screenshots

To save in `docs/deploy/`, with the account name and ID cropped out:

1. `rds.png`: the database's Connectivity & security tab: endpoint, `rds-ec2-1`, publicly accessible No.
2. `ec2.png`: the instance summary with the Elastic IP and t4g.micro.
3. `ec2-inbound.png`: the inbound rules of `catalog-ec2`.
4. `products.png`: the browser at `http://<elastic-ip>:3002/products`.

## Cost

On-demand prices in Mumbai from the AWS price list, 11 Dec 2026:

| What | Price |
| --- | --- |
| EC2 t4g.micro | $0.0056 an hour |
| RDS db.t4g.micro, PostgreSQL, Single-AZ | $0.021 an hour |
| Elastic IP, attached or not | $0.005 an hour |
| RDS storage | $0.131 per GB-month, $2.62 a month for 20 GiB |

With everything running, that is about $0.85 a day, plus the 8 GiB EC2 disk.

## Afterwards

Once the screenshots are saved:

- Terminate the instance, then release the Elastic IP: an unused Elastic IP still costs $0.005 an hour. Day 222 runs the catalog on Elastic Beanstalk instead.
- Stop the database (Actions → Stop temporarily) until Day 222. RDS starts it again by itself after 7 days.
