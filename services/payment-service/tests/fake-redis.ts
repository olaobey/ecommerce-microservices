/** In-memory stand-in for the few Redis commands the services use. */
export default class FakeRedis {
  static store = new Map<string, string>();
  on() {
    return this;
  }
  async get(key: string) {
    return FakeRedis.store.get(key) ?? null;
  }
  async getdel(key: string) {
    const value = await this.get(key);
    FakeRedis.store.delete(key);
    return value;
  }
  async set(key: string, value: string) {
    FakeRedis.store.set(key, value);
  }
  async del(...keys: string[]) {
    keys.forEach((key) => FakeRedis.store.delete(key));
  }
  disconnect() {}
}
