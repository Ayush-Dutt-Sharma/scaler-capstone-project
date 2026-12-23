const { generateKeyPairSync, randomBytes } = require('node:crypto');
const secret = () => randomBytes(32).toString('hex');
const lines = ['PRODUCT_SOURCE=db', 'SMTP_URL=smtp://localhost:1025', 'MAIL_FROM=shop@example.com'];

for (const [prefix, name, port] of [
  ['', 'catalog', 5432],
  ['USER_AUTH_', 'auth', 5433],
  ['ORDER_', 'orders', 5434],
  ['PAYMENT_', 'payments', 5435],
]) {
  const password = secret();
  lines.push(`${prefix}POSTGRES_USER=${name}`, `${prefix}POSTGRES_PASSWORD=${password}`, `${prefix}POSTGRES_DB=${name}`);
  lines.push(`${prefix}DATABASE_URL=postgresql://${name}:${password}@localhost:${port}/${name}`);
}

const mongo = secret();
lines.push('CART_MONGO_USER=cart', `CART_MONGO_PASSWORD=${mongo}`);
lines.push(`CART_DATABASE_URL=mongodb://cart:${mongo}@localhost:27017/cart?authSource=admin`);

for (const name of ['JWT_SECRET', 'CSRF_SECRET', 'OIDC_COOKIE_KEY', 'OIDC_CLIENT_SECRET', 'ORDER_SERVICE_KEY']) {
  lines.push(`${name}=${secret()}`);
}

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = [privateKey.export({ format: 'jwk' })];
lines.push(`OIDC_JWKS=${Buffer.from(JSON.stringify({ keys })).toString('base64')}`);
console.log(lines.join('\n'));
