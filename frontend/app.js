// Form handling
const form = document.getElementById('testForm');
const endpoint = document.getElementById('endpoint');
const requestCount = document.getElementById('requestCount');
const httpMethod = document.getElementById('httpMethod');
const requestBody = document.getElementById('requestBody');
const customHeaders = document.getElementById('customHeaders');
const bodyGroup = document.getElementById('bodyGroup');
const submitBtn = document.getElementById('submitBtn');
const loadHint = document.getElementById('loadHint');
const errorMsg = document.getElementById('errorMsg');
const resultsSection = document.getElementById('resultsSection');
const metricsGrid = document.getElementById('metricsGrid');
const insightsList = document.getElementById('insightsList');
const stabilityText = document.getElementById('stabilityText');
const exportJSONBtn = document.getElementById('exportJSON');
const exportCSVBtn = document.getElementById('exportCSV');

let lastTestResult = null;

requestCount.addEventListener('change', () => {
  const count = requestCount.value;
  const label = count === '1' ? 'request' : 'requests';
  loadHint.textContent = `Current load profile: ${count} ${label}`;
});

httpMethod.addEventListener('change', () => {
  const method = httpMethod.value;
  const needsBody = ['POST', 'PUT', 'PATCH'].includes(method);
  bodyGroup.style.display = needsBody ? 'block' : 'none';

  // Update endpoint placeholder based on method
  const placeholders = {
    GET: 'https://api.github.com/users/octocat',
    POST: 'https://httpbin.org/post',
    PUT: 'https://httpbin.org/put',
    DELETE: 'https://httpbin.org/delete',
    PATCH: 'https://httpbin.org/patch',
  };
  endpoint.placeholder = placeholders[method] || 'https://api.example.com/endpoint';
});

endpoint.addEventListener('input', () => {
  resultsSection.style.display = 'none';
  errorMsg.classList.remove('show');
  errorMsg.textContent = '';
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMsg.classList.remove('show');
  errorMsg.textContent = '';
  resultsSection.style.display = 'none';

  const endpointUrl = endpoint.value.trim();
  const count = parseInt(requestCount.value, 10);

  if (!endpointUrl) {
    showError('Please enter an endpoint URL.');
    return;
  }

  if (!count || count < 1 || count > 100) {
    showError('Request count must be between 1 and 100.');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Testing...';

  try {
    let parsedBody = null;
    let parsedHeaders = null;

    // Parse request body if present
    if (requestBody.value.trim()) {
      try {
        parsedBody = JSON.parse(requestBody.value);
      } catch (err) {
        showError('Invalid JSON in Request Body.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Run Test';
        return;
      }
    }

    // Parse custom headers if present
    if (customHeaders.value.trim()) {
      try {
        parsedHeaders = JSON.parse(customHeaders.value);
      } catch (err) {
        showError('Invalid JSON in Custom Headers.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Run Test';
        return;
      }
    }

    const response = await fetch('/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: endpointUrl,
        requestCount: count,
        method: httpMethod.value,
        body: parsedBody,
        headers: parsedHeaders,
      }),
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.message || 'Test failed.');
    }

    const result = await response.json();
    lastTestResult = result;
    displayResults(result);
  } catch (err) {
    showError(err.message || 'Unable to run performance test.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Run Test';
  }
});

function showError(message) {
  errorMsg.textContent = message;
  errorMsg.classList.add('show');
}

function displayResults(result) {
  const { metrics, insights } = result;

  metricsGrid.innerHTML = `
    <div class="metric-card">
      <div class="metric-label">Fastest</div>
      <div class="metric-value value-green">${metrics.fastestLatencyMs} ms</div>
      <div class="metric-hint">Best observed response</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Slowest</div>
      <div class="metric-value value-red">${metrics.slowestLatencyMs} ms</div>
      <div class="metric-hint">Worst observed response</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Response Time Range</div>
      <div class="metric-value value-amber">${metrics.responseTimeRangeMs} ms</div>
      <div class="metric-hint">Max - Min spread</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Success Rate</div>
      <div class="metric-value value-purple">${metrics.successRatePercent}%</div>
      <div class="metric-hint">${metrics.successfulRequests}/${metrics.totalRequests} succeeded</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Average Latency</div>
      <div class="metric-value value-blue">${metrics.averageLatencyMs} ms</div>
      <div class="metric-hint">Mean response time</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">P50 Latency</div>
      <div class="metric-value value-blue">${metrics.p50} ms</div>
      <div class="metric-hint">Median response time</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">P95 Latency</div>
      <div class="metric-value value-amber">${metrics.p95} ms</div>
      <div class="metric-hint">95th percentile</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">P99 Latency</div>
      <div class="metric-value value-red">${metrics.p99} ms</div>
      <div class="metric-hint">99th percentile</div>
    </div>
  `;

  insightsList.innerHTML = insights.map((insight) => `<li>${insight}</li>`).join('');
  stabilityText.textContent = `Stability score (std dev): ${metrics.stabilityScoreMs} ms`;

  // Populate request details table
  const requestsTableBody = document.getElementById('requestsTableBody');
  requestsTableBody.innerHTML = result.requests
    .map((req) => {
      const statusClass = req.success ? 'success' : 'error';
      const resultText = req.success ? 'Success' : 'Failed';
      const statusCode = req.statusCode || 'N/A';
      return `
        <tr>
          <td>${req.index}</td>
          <td><span class="request-status-code ${statusClass}">${statusCode}</span></td>
          <td><span class="request-latency">${req.latencyMs}</span></td>
          <td><span class="request-result ${statusClass}">${resultText}</span></td>
        </tr>
      `;
    })
    .join('');

  resultsSection.style.display = 'block';
}

function downloadJSON() {
  if (!lastTestResult) return;

  const dataStr = JSON.stringify(lastTestResult, null, 2);
  const dataBlob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(dataBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `latency-test-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadCSV() {
  if (!lastTestResult) return;

  const { metrics, requests } = lastTestResult;
  const timestamp = new Date().toISOString();

  // Create metrics section
  let csv = 'LATENCY LENS TEST RESULTS\n';
  csv += `Tested: ${timestamp}\n`;
  csv += `Endpoint: ${lastTestResult.endpoint}\n`;
  csv += '\nMETRICS\n';
  csv += 'Metric,Value\n';
  csv += `Total Requests,${metrics.totalRequests}\n`;
  csv += `Successful Requests,${metrics.successfulRequests}\n`;
  csv += `Success Rate,${metrics.successRatePercent}%\n`;
  csv += `Average Latency (ms),${metrics.averageLatencyMs}\n`;
  csv += `P50 Latency (ms),${metrics.p50}\n`;
  csv += `P95 Latency (ms),${metrics.p95}\n`;
  csv += `P99 Latency (ms),${metrics.p99}\n`;
  csv += `Fastest (ms),${metrics.fastestLatencyMs}\n`;
  csv += `Slowest (ms),${metrics.slowestLatencyMs}\n`;
  csv += `Response Time Range (ms),${metrics.responseTimeRangeMs}\n`;
  csv += `Stability Score (ms),${metrics.stabilityScoreMs}\n`;

  // Create requests section
  csv += '\nREQUEST DETAILS\n';
  csv += '#,Status,Latency (ms),Result\n';
  requests.forEach((req) => {
    const status = req.statusCode || 'N/A';
    const result = req.success ? 'Success' : 'Failed';
    csv += `${req.index},${status},${req.latencyMs},${result}\n`;
  });

  const dataBlob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(dataBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `latency-test-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

exportJSONBtn.addEventListener('click', downloadJSON);
exportCSVBtn.addEventListener('click', downloadCSV);
