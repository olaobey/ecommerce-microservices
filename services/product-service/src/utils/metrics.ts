import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

/** A number read from the database each time Prometheus asks. Keeps its last value if reading fails. */
export const observedGauge = (name: string, help: string, read: () => Promise<number>) =>
  new client.Gauge({
    name,
    help,
    registers: [registry],
    async collect() {
      try {
        this.set(await read());
      } catch {
        // The database being down is reported by /ready
      }
    },
  });
