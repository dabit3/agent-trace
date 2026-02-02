/**
 * Format analysis results for output
 */

import chalk from 'chalk';

/**
 * Format terminal report
 */
export function formatReport(trace, analysis, verbose = false) {
  const lines = [];
  
  // Header
  lines.push(chalk.cyan.bold('  ═══════════════════════════════════════════'));
  lines.push(chalk.cyan.bold('                TRACE ANALYSIS               '));
  lines.push(chalk.cyan.bold('  ═══════════════════════════════════════════\n'));
  
  // Metrics
  lines.push(chalk.bold('  Metrics'));
  lines.push(chalk.gray('  ───────────────────────────────────────────'));
  lines.push(`  Messages:        ${analysis.metrics.totalMessages}`);
  lines.push(`  Tool Calls:      ${analysis.metrics.toolCalls}`);
  lines.push(`  Unique Tools:    ${analysis.metrics.uniqueTools}`);
  lines.push(`  Errors:          ${analysis.metrics.errors > 0 ? chalk.red(analysis.metrics.errors) : chalk.green(analysis.metrics.errors)}`);
  lines.push(`  Est. Tokens:     ~${analysis.metrics.estimatedTokens.toLocaleString()}`);
  lines.push('');
  
  // Tool breakdown
  if (Object.keys(analysis.toolStats).length > 0) {
    lines.push(chalk.bold('  Tool Usage'));
    lines.push(chalk.gray('  ───────────────────────────────────────────'));
    
    const sorted = Object.entries(analysis.toolStats)
      .sort((a, b) => b[1].calls - a[1].calls);
    
    for (const [tool, stats] of sorted) {
      const bar = '█'.repeat(Math.min(stats.calls, 20));
      lines.push(`  ${tool.padEnd(25)} ${String(stats.calls).padStart(3)} ${chalk.cyan(bar)}`);
    }
    lines.push('');
  }
  
  // Issues
  if (analysis.issues.length > 0) {
    lines.push(chalk.bold('  Issues Detected'));
    lines.push(chalk.gray('  ───────────────────────────────────────────'));
    
    for (const issue of analysis.issues) {
      const icon = issue.severity === 'error' ? chalk.red('✖') 
                 : issue.severity === 'warning' ? chalk.yellow('⚠') 
                 : chalk.blue('ℹ');
      const label = issue.severity === 'error' ? chalk.red(issue.type)
                  : issue.severity === 'warning' ? chalk.yellow(issue.type)
                  : chalk.blue(issue.type);
      
      lines.push(`  ${icon} ${label}`);
      lines.push(chalk.gray(`    ${issue.message}`));
    }
    lines.push('');
  } else {
    lines.push(chalk.green('  ✓ No issues detected\n'));
  }
  
  // Verbose: Message timeline
  if (verbose) {
    lines.push(chalk.bold('  Message Timeline'));
    lines.push(chalk.gray('  ───────────────────────────────────────────'));
    
    for (const msg of trace.messages) {
      const roleColor = msg.role === 'user' ? chalk.green
                      : msg.role === 'assistant' ? chalk.blue
                      : chalk.magenta;
      
      let line = `  ${String(msg.index + 1).padStart(3)}. ${roleColor(msg.role.padEnd(10))}`;
      
      if (msg.toolCalls?.length) {
        const tools = msg.toolCalls.map(t => t.name).join(', ');
        line += chalk.cyan(` [${tools}]`);
      }
      
      if (msg.toolResults?.length) {
        const hasError = msg.toolResults.some(r => r.isError);
        line += hasError ? chalk.red(' (error)') : chalk.gray(' (result)');
      }
      
      if (msg.content) {
        const preview = msg.content.slice(0, 50).replace(/\n/g, ' ');
        line += chalk.gray(` "${preview}${msg.content.length > 50 ? '...' : ''}"`);
      }
      
      lines.push(line);
    }
    lines.push('');
  }
  
  // Summary line
  const status = analysis.issues.filter(i => i.severity === 'error').length > 0 ? chalk.red('ISSUES FOUND')
               : analysis.issues.filter(i => i.severity === 'warning').length > 0 ? chalk.yellow('WARNINGS')
               : chalk.green('CLEAN');
  
  lines.push(chalk.gray('  ───────────────────────────────────────────'));
  lines.push(`  Status: ${status}`);
  lines.push('');
  
  return lines.join('\n');
}

/**
 * Format HTML report
 */
export function formatHTML(trace, analysis) {
  const issueRows = analysis.issues.map(issue => {
    const color = issue.severity === 'error' ? '#ef4444' 
                : issue.severity === 'warning' ? '#f59e0b' 
                : '#3b82f6';
    return `
      <tr>
        <td style="color: ${color}; font-weight: bold;">${issue.severity.toUpperCase()}</td>
        <td>${issue.type}</td>
        <td>${escapeHtml(issue.message)}</td>
      </tr>
    `;
  }).join('');

  const toolRows = Object.entries(analysis.toolStats)
    .sort((a, b) => b[1].calls - a[1].calls)
    .map(([tool, stats]) => `
      <tr>
        <td><code>${escapeHtml(tool)}</code></td>
        <td>${stats.calls}</td>
        <td>
          <div style="background: #3b82f6; height: 12px; width: ${Math.min(stats.calls * 10, 200)}px; border-radius: 2px;"></div>
        </td>
      </tr>
    `).join('');

  const messageRows = trace.messages.map(msg => {
    const roleColor = msg.role === 'user' ? '#22c55e' 
                    : msg.role === 'assistant' ? '#3b82f6' 
                    : '#a855f7';
    
    let tools = '';
    if (msg.toolCalls?.length) {
      tools = msg.toolCalls.map(t => `<span class="tool-tag">${escapeHtml(t.name)}</span>`).join(' ');
    }
    
    const preview = msg.content ? escapeHtml(msg.content.slice(0, 100)) + (msg.content.length > 100 ? '...' : '') : '';
    
    return `
      <tr>
        <td>${msg.index + 1}</td>
        <td style="color: ${roleColor}; font-weight: bold;">${msg.role}</td>
        <td>${tools}</td>
        <td style="font-size: 12px; color: #666;">${preview}</td>
      </tr>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Agent Trace Analysis</title>
  <style>
    * { box-sizing: border-box; }
    body { 
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      max-width: 1200px; 
      margin: 0 auto; 
      padding: 20px;
      background: #0f172a;
      color: #e2e8f0;
    }
    h1, h2 { color: #38bdf8; }
    h1 { border-bottom: 2px solid #1e3a5f; padding-bottom: 10px; }
    .metrics { 
      display: grid; 
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); 
      gap: 15px; 
      margin: 20px 0;
    }
    .metric { 
      background: #1e293b; 
      padding: 20px; 
      border-radius: 8px;
      text-align: center;
    }
    .metric-value { font-size: 32px; font-weight: bold; color: #38bdf8; }
    .metric-label { font-size: 12px; color: #94a3b8; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { padding: 10px; text-align: left; border-bottom: 1px solid #334155; }
    th { background: #1e293b; color: #94a3b8; font-size: 12px; text-transform: uppercase; }
    tr:hover { background: #1e293b; }
    .tool-tag { 
      background: #1e3a5f; 
      color: #38bdf8; 
      padding: 2px 8px; 
      border-radius: 4px; 
      font-size: 12px;
      margin-right: 4px;
    }
    .status-clean { color: #22c55e; }
    .status-warning { color: #f59e0b; }
    .status-error { color: #ef4444; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>Agent Trace Analysis</h1>
  
  <div class="metrics">
    <div class="metric">
      <div class="metric-value">${analysis.metrics.totalMessages}</div>
      <div class="metric-label">Messages</div>
    </div>
    <div class="metric">
      <div class="metric-value">${analysis.metrics.toolCalls}</div>
      <div class="metric-label">Tool Calls</div>
    </div>
    <div class="metric">
      <div class="metric-value">${analysis.metrics.uniqueTools}</div>
      <div class="metric-label">Unique Tools</div>
    </div>
    <div class="metric">
      <div class="metric-value ${analysis.metrics.errors > 0 ? 'status-error' : ''}">${analysis.metrics.errors}</div>
      <div class="metric-label">Errors</div>
    </div>
    <div class="metric">
      <div class="metric-value">~${analysis.metrics.estimatedTokens.toLocaleString()}</div>
      <div class="metric-label">Est. Tokens</div>
    </div>
  </div>

  ${analysis.issues.length > 0 ? `
  <h2>Issues (${analysis.issues.length})</h2>
  <table>
    <thead>
      <tr><th>Severity</th><th>Type</th><th>Message</th></tr>
    </thead>
    <tbody>
      ${issueRows}
    </tbody>
  </table>
  ` : '<h2 class="status-clean">No Issues Detected</h2>'}

  ${Object.keys(analysis.toolStats).length > 0 ? `
  <h2>Tool Usage</h2>
  <table>
    <thead>
      <tr><th>Tool</th><th>Calls</th><th>Distribution</th></tr>
    </thead>
    <tbody>
      ${toolRows}
    </tbody>
  </table>
  ` : ''}

  <h2>Message Timeline</h2>
  <table>
    <thead>
      <tr><th>#</th><th>Role</th><th>Tools</th><th>Preview</th></tr>
    </thead>
    <tbody>
      ${messageRows}
    </tbody>
  </table>

  <footer style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #334155; color: #64748b; font-size: 12px;">
    Generated by agent-trace | Format: ${trace.format} | ${new Date().toISOString()}
  </footer>
</body>
</html>`;
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
