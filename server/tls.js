import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Keep the development key outside the directory served to browsers.
export function developmentTLS(addresses) {
  const dir = fileURLToPath(new URL('../build/tls/', import.meta.url));
  const cert = dir + 'camp.pem';
  const key = dir + 'camp.key';
  const ips = ['127.0.0.1', ...addresses];
  const current = existsSync(cert) && new X509Certificate(readFileSync(cert));
  if (!current || !existsSync(key) || Date.parse(current.validTo) <= Date.now()
      || !ips.every(ip => current.checkIP(ip))) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
      '-nodes', '-days', '90', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost,' + ips.map(ip => 'IP:' + ip).join(','),
      '-keyout', key, '-out', cert,
    ]);
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}
