const express = require('express');
const axios = require('axios');
const dotenv = require('dotenv');
const path = require('path');
const http = require('http');
const https = require('https');
const { performance } = require('perf_hooks');

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 5000;
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS) || 10000;
const WARMUP_REQUESTS = Math.max(0, Number(process.env.WARMUP_REQUESTS) || 1);
const MAX_CONCURRENCY = Math.max(1, Number(process.env.MAX_CONCURRENCY) || 5);

const axiosClient = axios.create({
  timeout: REQUEST_TIMEOUT_MS,
  validateStatus: () => true,
  httpAgent: new http.Agent({ keepAlive: true }),
  httpsAgent: new https.Agent({ keepAlive: true }),
});

app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

const getInsights = (metrics) => {
  const insights = [];

  if (metrics.successRatePercent < 70) {
    insights.push('Reliability is poor. Many requests are failing under this load.');
  } else if (metrics.successRatePercent < 95) {
    insights.push('Reliability is moderate. Some requests failed and may need investigation.');
  } else {
    insights.push('Reliability is strong with a high success rate across requests.');
  }

  if (metrics.averageLatencyMs > 1000) {
    insights.push('Average latency is high. The endpoint may struggle under this load profile.');
  } else if (metrics.averageLatencyMs > 400) {
    insights.push('Latency is acceptable but could be optimized for better responsiveness.');
  } else {
    insights.push('Latency is low and responses are fast overall.');
  }

  if (metrics.stabilityScoreMs > 250) {
    insights.push('Stability is weak. Response times vary significantly between requests.');
  } else if (metrics.stabilityScoreMs > 100) {
    insights.push('Stability is fair with noticeable response time fluctuations.');
  } else {
    insights.push('Stability is good with consistent response times.');
  }

  return insights;
};

const round2 = (value) => Math.round(value * 100) / 100;

const calculatePercentile = (sortedValues, percentile) => {
  const index = (percentile / 100) * (sortedValues.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index % 1;

  if (lower === upper) {
    return sortedValues[lower];
  }

  return round2(sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight);
};

const runWithConcurrency = async (total, concurrency, task) => {
  const safeConcurrency = Math.min(Math.max(1, concurrency), total);
  const results = new Array(total);
  let cursor = 0;

  const workers = Array.from({ length: safeConcurrency }, async () => {
    while (cursor < total) {
      const currentIndex = cursor;
      cursor += 1;
      results[currentIndex] = await task(currentIndex);
    }
  });

  await Promise.all(workers);
  return results;
};

const sendRequest = async ({ endpoint, method, body, headers }) => {
  const axiosConfig = {};

  if (headers && typeof headers === 'object') {
    axiosConfig.headers = headers;
  }

  switch (method) {
    case 'GET':
      return axiosClient.get(endpoint, axiosConfig);
    case 'POST':
      return axiosClient.post(endpoint, body || {}, axiosConfig);
    case 'PUT':
      return axiosClient.put(endpoint, body || {}, axiosConfig);
    case 'DELETE':
      return axiosClient.delete(endpoint, axiosConfig);
    case 'PATCH':
      return axiosClient.patch(endpoint, body || {}, axiosConfig);
    default:
      return axiosClient.get(endpoint, axiosConfig);
  }
};

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'LatencyLens API' });
});

app.post('/api/test', async (req, res) => {
  const { endpoint, requestCount, method = 'GET', body, headers } = req.body;

  if (!endpoint || typeof endpoint !== 'string') {
    return res.status(400).json({ message: 'Endpoint is required.' });
  }

  const normalizedCount = Number(requestCount);
  if (!Number.isInteger(normalizedCount) || normalizedCount < 1 || normalizedCount > 100) {
    return res.status(400).json({ message: 'Request count must be an integer between 1 and 100.' });
  }

  const validMethods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];
  if (!validMethods.includes(method)) {
    return res.status(400).json({ message: `HTTP method must be one of: ${validMethods.join(', ')}` });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    return res.status(400).json({ message: 'Please provide a valid URL.' });
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return res.status(400).json({ message: 'Only HTTP/HTTPS endpoints are supported.' });
  }

  try {
    const warmupCount = Math.min(WARMUP_REQUESTS, normalizedCount);
    for (let i = 0; i < warmupCount; i += 1) {
      try {
        await sendRequest({ endpoint, method, body, headers });
      } catch {
        // Warm-up is intentionally excluded from metrics and can fail silently.
      }
    }

    const results = await runWithConcurrency(
      normalizedCount,
      Math.min(MAX_CONCURRENCY, normalizedCount),
      async (index) => {
        const startedAt = performance.now();
        try {
          const response = await sendRequest({ endpoint, method, body, headers });
          const latencyMs = round2(performance.now() - startedAt);
          const ok = response.status >= 200 && response.status < 400;

          return {
            index: index + 1,
            latencyMs,
            statusCode: response.status,
            success: ok,
            error: null,
          };
        } catch (error) {
          const latencyMs = round2(performance.now() - startedAt);
          return {
            index: index + 1,
            latencyMs,
            statusCode: null,
            success: false,
            error: error.message,
          };
        }
      }
    );
    const latencies = results.map((entry) => entry.latencyMs);
    const successfulRequests = results.filter((entry) => entry.success).length;
    const totalRequests = results.length;

    const averageLatencyMs = round2(latencies.reduce((sum, value) => sum + value, 0) / totalRequests);
    const fastestLatencyMs = round2(Math.min(...latencies));
    const slowestLatencyMs = round2(Math.max(...latencies));
    const responseTimeRangeMs = round2(slowestLatencyMs - fastestLatencyMs);
    const successRatePercent = round2((successfulRequests / totalRequests) * 100);

    const variance =
      latencies.reduce((sum, value) => sum + (value - averageLatencyMs) ** 2, 0) / totalRequests;
    const stabilityScoreMs = round2(Math.sqrt(variance));

    // Calculate percentiles
    const sortedLatencies = [...latencies].sort((a, b) => a - b);
    const p50 = calculatePercentile(sortedLatencies, 50);
    const p95 = calculatePercentile(sortedLatencies, 95);
    const p99 = calculatePercentile(sortedLatencies, 99);

    const metrics = {
      totalRequests,
      successfulRequests,
      averageLatencyMs,
      fastestLatencyMs,
      slowestLatencyMs,
      responseTimeRangeMs,
      successRatePercent,
      stabilityScoreMs,
      p50,
      p95,
      p99,
    };

    return res.json({
      endpoint,
      metrics,
      insights: getInsights(metrics),
      requests: results,
      testedAt: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(500).json({
      message: 'Unexpected server error while running test.',
      details: error.message,
    });
  }
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

app.listen(port, () => {
  console.log(`LatencyLens running on http://localhost:${port}`);
});
