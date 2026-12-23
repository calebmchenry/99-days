import { networkInterfaces } from 'node:os';
import { createSession } from './session.js';
import { developmentTLS } from './tls.js';

const addresses = Object.values(networkInterfaces()).flat()
  .filter(net => net.family === 'IPv4' && !net.internal)
  .map(net => net.address);
const server = createSession(developmentTLS(addresses));
server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0', () => {
  const { port } = server.address();
  console.log('Laptop   https://localhost:' + port);
  for (const address of addresses) {
    console.log(`Network  https://${address}:${port}`);
  }
});
