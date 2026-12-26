var q = require('q');
const querystring = require('querystring');
var RaveUtils = require('../utils/rave.utils');
const telemetry = require('../utils/logger');
var Security = require('./security');

var RaveBase = function (public_key, secret_key, _base_url) {
  RaveUtils.emptyCheck(public_key, 'Public Key required');
  RaveUtils.emptyCheck(secret_key, 'Secret Key required');

  telemetry.init(public_key);

  var public_key = public_key;
  var secret_key = secret_key;
  var base_url = 'https://api.flutterwave.com/';

  // Override BaseURL
  if (_base_url && typeof _base_url === 'string') {
    base_url = _base_url;
  }

  this.getPublicKey = function () {
    return public_key;
  };

  this.getSecretKey = function () {
    return secret_key;
  };

  this.getBaseUrl = function () {
    return base_url;
  };

  this.setBaseUrl = function (new_base_url) {
    if (new_base_url) {
      base_url = new_base_url;
    }
  };

  this.request = function (path, payload, callback) {
    var requestOptions = {};
    var requestMethod = RaveUtils.initDefaultValue(
      payload.method,
      'POST' || 'PUT',
    );
    var datakey = requestMethod == 'POST' || 'PUT' ? 'body' : 'qs';
    var requestJSON = datakey == 'body' ? true : false;
    var includeQueryParams = RaveUtils.initDefaultValue(
      payload.excludeQuery,
      false,
    );

    // Build URL
    let fullUrl = this.getBaseUrl() + path;

    // Prepare request options for fetch
    const fetchOptions = {
      method: requestMethod,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.getSecretKey()}`,
      },
    };

    // Handle query parameters for GET requests
    if (requestMethod === 'GET') {
      delete payload.method;
      if (!includeQueryParams) {
        delete payload.excludeQuery;
        const queryParams = querystring.stringify(payload);
        if (queryParams) {
          fullUrl += fullUrl.includes('?') ? '&' : '?';
          fullUrl += queryParams;
        }
      }
    } else {
      // Handle request body for non-GET requests
      if (Object.keys(payload).length > 0) {
        // Remove method and excludeQuery properties before sending
        const payloadCopy = { ...payload };
        delete payloadCopy.method;
        delete payloadCopy.excludeQuery;
        fetchOptions.body = JSON.stringify(payloadCopy);
      }
    }

    // Store original options for legacy compatibility
    requestOptions.uri = path;
    requestOptions.baseUrl = this.getBaseUrl();
    requestOptions.method = requestMethod;
    requestOptions[datakey] = RaveUtils.initDefaultValue(payload, {});
    requestOptions.json = requestJSON;
    requestOptions.headers = fetchOptions.headers;

    if (callback) {
      telemetry.logRequest(requestMethod, path);
      this._makeRequest(fullUrl, fetchOptions, callback);
      return requestOptions;
    } else {
      telemetry.logRequest(requestMethod, path);
      return this._makePromiseRequest(fullUrl, fetchOptions);
    }
  };
};

RaveBase.prototype.encrypt = function (data) {
  var encryption_key = Security.getEncryptionKey(this.getSecretKey());
  return Security.encrypt(encryption_key, JSON.stringify(data));
};

RaveBase.prototype.getIntegrityHash = function (data) {
  return Security.getIntegrityHash(
    data,
    this.getPublicKey(),
    this.getSecretKey(),
  );
};

// A response body can only be read once, so read it as text and then parse it.
// Bodies that are not JSON, e.g. a gateway error page, are returned as text.
async function send(url, fetchOptions) {
  const response = await fetch(url, fetchOptions);
  const res = {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers.entries()),
  };
  const text = await response.text();

  let body;
  try {
    body = JSON.parse(text);
  } catch (err) {
    return { res, body: text || {} };
  }

  if (body?.status === 'error') {
    telemetry.logError(body.code || 'API_ERROR', body.message);
  }
  return { res, body };
}

RaveBase.prototype._makeRequest = function (url, fetchOptions, callback) {
  send(url, fetchOptions).then(
    ({ res, body }) => callback(null, res, body),
    (err) => {
      telemetry.logError(err.code || 'REQUEST_FAILED', err.message);
      callback(err, {}, {});
    },
  );
};

RaveBase.prototype._makePromiseRequest = async function (url, fetchOptions) {
  try {
    return await send(url, fetchOptions);
  } catch (err) {
    telemetry.logError(err.code || 'REQUEST_FAILED', err.message);
    throw err;
  }
};

module.exports = RaveBase;
