/* API client with bearer token */
/* exported API */
const API = (() => {
  let token = localStorage.getItem('sms_token') || null;

  async function request(method, url, body, isForm = false) {
    const headers = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body && !isForm) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(url, {
        method, headers,
        body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
      });
    } catch {
      throw new Error('Cannot reach the server. Check your connection and try again.');
    }
    let data = null;
    try { data = await res.json(); } catch { /* non-json */ }
    if (res.status === 401 && url !== '/api/auth/login') {
      setToken(null);
      if (typeof App !== 'undefined') { App.user = null; App.perms = null; }
      if (location.hash !== '#/login') location.hash = '#/login';
      throw new Error(data?.error || 'Session expired');
    }
    if (res.status === 403 && data?.code === 'PASSWORD_CHANGE_REQUIRED') {
      if (location.hash !== '#/change-password') location.hash = '#/change-password';
    }
    if (!res.ok) {
      const err = new Error(data?.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = data?.code;
      throw err;
    }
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
