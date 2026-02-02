#!/usr/bin/env node

import { readFileSync } from 'fs';
import { parseTrace } from '../lib/parser.js';
import { analyzeTrace } from '../lib/analyzer.js';

console.log('Running agent-trace tests...\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
    passed++;
  } catch (err) {
    console.log(`✗ ${name}`);
    console.log(`  Error: ${err.message}`);
    failed++;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

// Test: Parse OpenAI format
test('Parse OpenAI format', () => {
  const data = JSON.parse(readFileSync('./test/sample-trace.json', 'utf-8'));
  const trace = parseTrace(data, 'auto');
  
  assert(trace.format === 'openai', `Expected openai format, got ${trace.format}`);
  assert(trace.messages.length === 10, `Expected 10 messages, got ${trace.messages.length}`);
  assert(trace.metadata.userMessages === 1, 'Expected 1 user message');
  assert(trace.metadata.toolMessages === 4, 'Expected 4 tool messages');
});

// Test: Analyze trace with consecutive tool calls
test('Analyze trace with consecutive tool calls', () => {
  const data = JSON.parse(readFileSync('./test/sample-trace.json', 'utf-8'));
  const trace = parseTrace(data, 'auto');
  const analysis = analyzeTrace(trace);
  
  assert(analysis.metrics.toolCalls === 4, `Expected 4 tool calls, got ${analysis.metrics.toolCalls}`);
  assert(analysis.metrics.uniqueTools === 1, 'Expected 1 unique tool');
  // 4 consecutive exec calls triggers loop detection (threshold is 3)
  assert(analysis.loops.length === 1, 'Should detect 1 loop (4 consecutive exec calls)');
});

// Test: Detect issues in problematic trace
test('Detect issues in problematic trace', () => {
  const data = JSON.parse(readFileSync('./test/problematic-trace.json', 'utf-8'));
  const trace = parseTrace(data, 'auto');
  const analysis = analyzeTrace(trace);
  
  assert(analysis.metrics.toolCalls === 7, `Expected 7 tool calls, got ${analysis.metrics.toolCalls}`);
  assert(analysis.errors.length > 0, 'Should detect errors');
  assert(analysis.issues.some(i => i.type === 'ERROR'), 'Should have ERROR issues');
});

// Test: Parse Anthropic format
test('Parse Anthropic format', () => {
  const anthropicData = [
    {
      role: 'user',
      content: [{ type: 'text', text: 'Hello' }]
    },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Let me check.' },
        { type: 'tool_use', id: 'tool_1', name: 'read_file', input: { path: 'test.txt' } }
      ]
    }
  ];
  
  const trace = parseTrace(anthropicData, 'auto');
  assert(trace.format === 'anthropic', `Expected anthropic format, got ${trace.format}`);
  assert(trace.messages.length === 2, 'Expected 2 messages');
  assert(trace.messages[1].toolCalls.length === 1, 'Expected 1 tool call');
});

// Test: Token estimation
test('Token estimation', () => {
  const data = JSON.parse(readFileSync('./test/sample-trace.json', 'utf-8'));
  const trace = parseTrace(data, 'auto');
  const analysis = analyzeTrace(trace);
  
  assert(analysis.metrics.estimatedTokens > 0, 'Should estimate tokens');
  assert(analysis.metrics.estimatedTokens < 10000, 'Token estimate should be reasonable');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
