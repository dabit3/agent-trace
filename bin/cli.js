#!/usr/bin/env node

import { program } from 'commander';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import chalk from 'chalk';
import { parseTrace } from '../lib/parser.js';
import { analyzeTrace } from '../lib/analyzer.js';
import { formatReport, formatHTML } from '../lib/formatter.js';

program
  .name('agent-trace')
  .description('Debug AI agent sessions by analyzing conversation traces')
  .version('1.0.0');

program
  .command('analyze')
  .description('Analyze an agent conversation trace')
  .argument('<file>', 'Path to conversation log (JSON)')
  .option('-f, --format <type>', 'Input format: openai, anthropic, generic (auto-detected)', 'auto')
  .option('-o, --output <file>', 'Output report to file')
  .option('--html', 'Generate HTML report')
  .option('--json', 'Output raw analysis as JSON')
  .option('-v, --verbose', 'Show detailed trace information')
  .action(async (file, options) => {
    try {
      if (!existsSync(file)) {
        console.error(chalk.red(`Error: File not found: ${file}`));
        process.exit(1);
      }

      const raw = readFileSync(file, 'utf-8');
      let data;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        // Try JSONL format
        data = raw.trim().split('\n').map(line => JSON.parse(line));
      }

      console.log(chalk.cyan('\n  Agent Trace Analyzer\n'));
      console.log(chalk.gray(`  Analyzing: ${file}\n`));

      const trace = parseTrace(data, options.format);
      const analysis = analyzeTrace(trace);

      if (options.json) {
        const output = JSON.stringify(analysis, null, 2);
        if (options.output) {
          writeFileSync(options.output, output);
          console.log(chalk.green(`  JSON report saved to: ${options.output}`));
        } else {
          console.log(output);
        }
        return;
      }

      if (options.html) {
        const html = formatHTML(trace, analysis);
        const outFile = options.output || file.replace(/\.json$/, '') + '-report.html';
        writeFileSync(outFile, html);
        console.log(chalk.green(`  HTML report saved to: ${outFile}\n`));
        return;
      }

      const report = formatReport(trace, analysis, options.verbose);
      
      if (options.output) {
        writeFileSync(options.output, report.replace(/\x1b\[[0-9;]*m/g, '')); // Strip ANSI
        console.log(chalk.green(`  Report saved to: ${options.output}\n`));
      }
      
      console.log(report);

    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      if (process.env.DEBUG) console.error(err.stack);
      process.exit(1);
    }
  });

program
  .command('summary')
  .description('Quick summary of an agent trace')
  .argument('<file>', 'Path to conversation log (JSON)')
  .action(async (file) => {
    try {
      if (!existsSync(file)) {
        console.error(chalk.red(`Error: File not found: ${file}`));
        process.exit(1);
      }

      const raw = readFileSync(file, 'utf-8');
      let data;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        data = raw.trim().split('\n').map(line => JSON.parse(line));
      }

      const trace = parseTrace(data, 'auto');
      const analysis = analyzeTrace(trace);

      console.log(chalk.cyan('\n  Quick Summary\n'));
      console.log(`  ${chalk.bold('Messages:')} ${trace.messages.length}`);
      console.log(`  ${chalk.bold('Tool Calls:')} ${analysis.metrics.toolCalls}`);
      console.log(`  ${chalk.bold('Errors:')} ${analysis.metrics.errors}`);
      console.log(`  ${chalk.bold('Est. Tokens:')} ~${analysis.metrics.estimatedTokens.toLocaleString()}`);
      
      if (analysis.issues.length > 0) {
        console.log(chalk.yellow(`\n  Issues Found: ${analysis.issues.length}`));
        analysis.issues.slice(0, 3).forEach(issue => {
          console.log(chalk.yellow(`    - ${issue.type}: ${issue.message}`));
        });
      } else {
        console.log(chalk.green('\n  No issues detected'));
      }
      console.log('');

    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      process.exit(1);
    }
  });

program
  .command('diff')
  .description('Compare two agent traces to find divergence points')
  .argument('<file1>', 'First trace file')
  .argument('<file2>', 'Second trace file')
  .action(async (file1, file2) => {
    try {
      const load = (f) => {
        const raw = readFileSync(f, 'utf-8');
        try { return JSON.parse(raw); }
        catch { return raw.trim().split('\n').map(line => JSON.parse(line)); }
      };

      const trace1 = parseTrace(load(file1), 'auto');
      const trace2 = parseTrace(load(file2), 'auto');

      console.log(chalk.cyan('\n  Trace Comparison\n'));
      console.log(`  ${chalk.bold('Trace 1:')} ${trace1.messages.length} messages, ${trace1.messages.filter(m => m.toolCalls?.length).length} tool calls`);
      console.log(`  ${chalk.bold('Trace 2:')} ${trace2.messages.length} messages, ${trace2.messages.filter(m => m.toolCalls?.length).length} tool calls`);

      // Find first divergence
      let divergeAt = -1;
      const minLen = Math.min(trace1.messages.length, trace2.messages.length);
      
      for (let i = 0; i < minLen; i++) {
        const m1 = trace1.messages[i];
        const m2 = trace2.messages[i];
        
        if (m1.role !== m2.role) {
          divergeAt = i;
          break;
        }
        
        // Check tool calls
        const t1 = m1.toolCalls?.map(t => t.name).join(',') || '';
        const t2 = m2.toolCalls?.map(t => t.name).join(',') || '';
        if (t1 !== t2) {
          divergeAt = i;
          break;
        }
      }

      if (divergeAt === -1 && trace1.messages.length !== trace2.messages.length) {
        divergeAt = minLen;
      }

      if (divergeAt === -1) {
        console.log(chalk.green('\n  Traces appear identical in structure\n'));
      } else {
        console.log(chalk.yellow(`\n  Divergence at message ${divergeAt + 1}:`));
        
        const m1 = trace1.messages[divergeAt];
        const m2 = trace2.messages[divergeAt];
        
        console.log(chalk.gray(`\n  Trace 1: ${m1?.role || '(missing)'}`));
        if (m1?.toolCalls?.length) {
          console.log(chalk.gray(`    Tools: ${m1.toolCalls.map(t => t.name).join(', ')}`));
        }
        
        console.log(chalk.gray(`\n  Trace 2: ${m2?.role || '(missing)'}`));
        if (m2?.toolCalls?.length) {
          console.log(chalk.gray(`    Tools: ${m2.toolCalls.map(t => t.name).join(', ')}`));
        }
        console.log('');
      }

    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      process.exit(1);
    }
  });

program.parse();
