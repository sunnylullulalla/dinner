/* window.storage(get/set)와 동일한 비동기 인터페이스를 localStorage로 구현 */
const storage = {
  async get(key) {
    const value = localStorage.getItem(key);
    return value === null ? null : { value };
  },
  async set(key, value) {
    localStorage.setItem(key, value);
  },
};

export default storage;
