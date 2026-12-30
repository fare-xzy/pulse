// 代码生成：把当前请求 (method/url/headers/body) 转成各语言片段

function sq(s) {
  // shell 单引号转义
  return `'${String(s ?? '').replace(/'/g, `'\\''`)}'`;
}

function dq(s) {
  return JSON.stringify(String(s ?? ''));
}

function headerPairs(headers) {
  return (headers || []).filter(([k, v]) => k && !['content-length', 'host'].includes(String(k).toLowerCase()) && v !== '');
}

export function toCurl({ method, url, headers, body }) {
  const parts = [`curl -X ${method || 'GET'} ${sq(url || '')}`];
  for (const [k, v] of headerPairs(headers)) parts.push(`  -H ${sq(`${k}: ${v}`)}`);
  if (body) parts.push(`  --data-raw ${sq(body)}`);
  return parts.join(' \\\n');
}

export function toFetch({ method, url, headers, body }) {
  const hs = headerPairs(headers);
  const lines = [];
  lines.push('const res = await fetch(' + dq(url || '') + ', {');
  lines.push(`  method: ${dq((method || 'GET').toUpperCase())},`);
  if (hs.length) {
    lines.push('  headers: {');
    for (const [k, v] of hs) lines.push(`    ${dq(k)}: ${dq(v)},`);
    lines.push('  },');
  }
  if (body) lines.push(`  body: ${dq(body)},`);
  lines.push('});');
  lines.push('console.log(res.status, await res.text());');
  return lines.join('\n');
}

export function toPython({ method, url, headers, body }) {
  const hs = headerPairs(headers);
  const lines = ['import requests', ''];
  lines.push(`url = ${dq(url || '')}`);
  if (hs.length) {
    lines.push('headers = {');
    for (const [k, v] of hs) lines.push(`    ${dq(k)}: ${dq(v)},`);
    lines.push('}');
  } else {
    lines.push('headers = {}');
  }
  if (body) lines.push(`payload = ${dq(body)}`);
  const args = ['url', 'headers=headers'];
  if (body) args.push('data=payload');
  lines.push(`resp = requests.request(${dq((method || 'GET').toUpperCase())}, ${args.join(', ')})`);
  lines.push('print(resp.status_code)');
  lines.push('print(resp.text)');
  return lines.join('\n');
}

export function toJava({ method, url, headers, body }) {
  const hs = headerPairs(headers);
  const lines = [
    'var client = java.net.http.HttpClient.newHttpClient();',
    'var builder = java.net.http.HttpRequest.newBuilder()',
    `    .uri(java.net.URI.create(${dq(url || '')}))${hs.length || body ? '' : ';'}`,
  ];
  if (hs.length || body) {
    hs.forEach(([k, v], i) => {
      lines.push(`    .header(${dq(k)}, ${dq(v)})${i === hs.length - 1 && !body ? ';' : ''}`);
    });
    if (body) {
      lines.push(
        `    .method(${dq((method || 'GET').toUpperCase())}, java.net.http.HttpRequest.BodyPublishers.ofString(${dq(body)}));`,
      );
    }
  }
  lines.push('');
  lines.push('var resp = client.send(builder.build(), java.net.http.HttpResponse.BodyHandlers.ofString());');
  lines.push('System.out.println(resp.statusCode());');
  lines.push('System.out.println(resp.body());');
  return lines.join('\n');
}

export function toGo({ method, url, headers, body }) {
  const hs = headerPairs(headers);
  const lines = ['package main', '', 'import (', '\t"fmt"', '\t"io"', '\t"net/http"', body ? '\t"strings"' : null, ')', '', 'func main() {'];
  lines.push(`\treq, err := http.NewRequest(${dq((method || 'GET').toUpperCase())}, ${dq(url || '')}, ${body ? `strings.NewReader(${dq(body)})` : 'nil'})`);
  lines.push('\tif err != nil { panic(err) }');
  for (const [k, v] of hs) lines.push(`\treq.Header.Set(${dq(k)}, ${dq(v)})`);
  lines.push('\tresp, err := http.DefaultClient.Do(req)');
  lines.push('\tif err != nil { panic(err) }');
  lines.push('\tdefer resp.Body.Close()');
  lines.push('\tbodyBytes, _ := io.ReadAll(resp.Body)');
  lines.push('\tfmt.Println(resp.StatusCode, string(bodyBytes))');
  lines.push('}');
  return lines.filter((l) => l !== null).join('\n');
}

export const GENERATORS = [
  ['curl', 'cURL', toCurl],
  ['js', 'JavaScript (fetch)', toFetch],
  ['python', 'Python (requests)', toPython],
  ['java', 'Java 11 (HttpClient)', toJava],
  ['go', 'Go (net/http)', toGo],
];
