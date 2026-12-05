/* API client with bearer token */
const API = (() => {
  let token = localStorage.getItem('sms_token') || null;

  async function request(method, url, body, isForm = false) {
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body && !isForm) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, {
      method, headers,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-json */ }
    if (res.status === 401) {
      setToken(null);
      if (location.hash !== '#/login') { location.hash = '#/login'; }
      throw new Error(data?.error || 'Session expired');
    }
    if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
    return data;
  }

  function setToken(t) {
    token = t;
    if (t) localStorage.setItem('sms_token', t);
    else localStorage.removeItem('sms_token');
  }

  return {
    setToken,
    hasToken: () => !!token,
    get: (url) => request('GET', url),
    post: (url, body) => request('POST', url, body),
    put: (url, body) => request('PUT', url, body),
    del: (url) => request('DELETE', url),
    upload: (url, formData) => request('POST', url, formData, true),
  };
})();
