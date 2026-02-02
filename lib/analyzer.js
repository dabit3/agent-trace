/**
 * Analyze parsed traces to find patterns and issues
 */

/**
 * Estimate token count (rough approximation)
 */
function estimateTokens(text) {
  if (!text) return 0;
  // Rough estimate: ~4 chars per token for English
  return Math.ceil(text.length / 4);
}

/**
 * Detect tool call loops (same tool called repeatedly)
 */
function detectLoops(messages, threshold = 3) {
  const loops = [];
  const toolSequence = [];
  
  for (const msg of messages) {
    if (msg.toolCalls?.length) {
      for (const tc of msg.toolCalls) {
        toolSequence.push({ name: tc.name, index: msg.index });
      }
    }
  }
  
  // Find consecutive repeats
  let currentTool = null;
  let count = 0;
  let startIdx = 0;
  
  for (let i = 0; i < toolSequence.length; i++) {
    const tool = toolSequence[i];
    if (tool.name === currentTool) {
      count++;
    } else {
      if (count >= threshold) {
        loops.push({
          tool: currentTool,
          count,
          startMessage: startIdx,
          endMessage: toolSequence[i - 1].index,
        });
      }
      currentTool = tool.name;
      count = 1;
      startIdx = tool.index;
    }
  }
  
  // Check final sequence
  if (count >= threshold) {
    loops.push({
      tool: currentTool,
      count,
      startMessage: startIdx,
      endMessage: toolSequence[toolSequence.length - 1]?.index,
    });
  }
  
  return loops;
}

/**
 * Detect error patterns
 */
function detectErrors(messages) {
  const errors = [];
  
  for (const msg of messages) {
    // Check tool results for errors
    if (msg.toolResults?.length) {
      for (const result of msg.toolResults) {
        if (result.isError) {
          errors.push({
            type: 'tool_error',
            message: msg.index,
            content: result.content?.slice(0, 200),
          });
        }
        // Check content for error patterns
        const content = result.content?.toLowerCase() || '';
        if (content.includes('error') || content.includes('exception') || content.includes('failed')) {
          errors.push({
            type: 'error_in_output',
            message: msg.index,
            content: result.content?.slice(0, 200),
          });
        }
      }
    }
    
    // Check assistant messages for error acknowledgments
    if (msg.role === 'assistant' && msg.content) {
      const content = msg.content.toLowerCase();
      if (content.includes('i apologize') || content.includes('error occurred') || 
          content.includes('failed to') || content.includes('unable to')) {
        errors.push({
          type: 'assistant_error_ack',
          message: msg.index,
          content: msg.content.slice(0, 200),
        });
      }
    }
  }
  
  return errors;
}

/**
 * Detect long reasoning chains without tool use
 */
function detectLongChains(messages, threshold = 5) {
  const chains = [];
  let chainStart = null;
  let chainLength = 0;
  
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    
    if (msg.role === 'assistant' && !msg.toolCalls?.length) {
      if (chainStart === null) chainStart = i;
      chainLength++;
    } else if (msg.toolCalls?.length || msg.role === 'user') {
      if (chainLength >= threshold) {
        chains.push({
          start: chainStart,
          end: i - 1,
          length: chainLength,
        });
      }
      chainStart = null;
      chainLength = 0;
    }
  }
  
  if (chainLength >= threshold) {
    chains.push({
      start: chainStart,
      end: messages.length - 1,
      length: chainLength,
    });
  }
  
  return chains;
}

/**
 * Analyze tool usage patterns
 */
function analyzeToolUsage(messages) {
  const toolStats = {};
  
  for (const msg of messages) {
    if (msg.toolCalls?.length) {
      for (const tc of msg.toolCalls) {
        if (!toolStats[tc.name]) {
          toolStats[tc.name] = { calls: 0, firstUse: msg.index, lastUse: msg.index };
        }
        toolStats[tc.name].calls++;
        toolStats[tc.name].lastUse = msg.index;
      }
    }
  }
  
  return toolStats;
}

/**
 * Detect potential rabbit-holing (deep nesting without progress)
 */
function detectRabbitHoles(messages, toolStats) {
  const issues = [];
  
  // Check for tools called many times with little user interaction
  const userMessageCount = messages.filter(m => m.role === 'user').length;
  
  for (const [tool, stats] of Object.entries(toolStats)) {
    if (stats.calls > 10 && userMessageCount < 3) {
      issues.push({
        type: 'excessive_tool_use',
        tool,
        calls: stats.calls,
        userMessages: userMessageCount,
      });
    }
  }
  
  // Check for long stretches without user input
  let lastUserIdx = -1;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === 'user') {
      if (lastUserIdx !== -1 && i - lastUserIdx > 20) {
        issues.push({
          type: 'long_autonomous_stretch',
          start: lastUserIdx,
          end: i,
          messages: i - lastUserIdx,
        });
      }
      lastUserIdx = i;
    }
  }
  
  // Check remaining stretch
  if (lastUserIdx !== -1 && messages.length - lastUserIdx > 20) {
    issues.push({
      type: 'long_autonomous_stretch',
      start: lastUserIdx,
      end: messages.length - 1,
      messages: messages.length - lastUserIdx,
    });
  }
  
  return issues;
}

/**
 * Main analysis function
 */
export function analyzeTrace(trace) {
  const { messages } = trace;
  
  // Calculate metrics
  let totalTokens = 0;
  let toolCallCount = 0;
  let errorCount = 0;
  
  for (const msg of messages) {
    totalTokens += estimateTokens(msg.content);
    if (msg.toolCalls?.length) {
      toolCallCount += msg.toolCalls.length;
      for (const tc of msg.toolCalls) {
        totalTokens += estimateTokens(tc.arguments);
      }
    }
    if (msg.toolResults?.length) {
      for (const tr of msg.toolResults) {
        totalTokens += estimateTokens(tr.content);
        if (tr.isError) errorCount++;
      }
    }
  }
  
  const toolStats = analyzeToolUsage(messages);
  const loops = detectLoops(messages);
  const errors = detectErrors(messages);
  const longChains = detectLongChains(messages);
  const rabbitHoles = detectRabbitHoles(messages, toolStats);
  
  // Compile issues
  const issues = [];
  
  for (const loop of loops) {
    issues.push({
      type: 'TOOL_LOOP',
      severity: 'warning',
      message: `Tool "${loop.tool}" called ${loop.count} times consecutively (messages ${loop.startMessage}-${loop.endMessage})`,
      details: loop,
    });
  }
  
  for (const error of errors) {
    issues.push({
      type: 'ERROR',
      severity: error.type === 'tool_error' ? 'error' : 'warning',
      message: `${error.type} at message ${error.message}`,
      details: error,
    });
  }
  
  for (const chain of longChains) {
    issues.push({
      type: 'LONG_CHAIN',
      severity: 'info',
      message: `${chain.length} assistant messages without tool use (messages ${chain.start}-${chain.end})`,
      details: chain,
    });
  }
  
  for (const rh of rabbitHoles) {
    issues.push({
      type: 'RABBIT_HOLE',
      severity: 'warning',
      message: rh.type === 'excessive_tool_use' 
        ? `Tool "${rh.tool}" called ${rh.calls} times with only ${rh.userMessages} user messages`
        : `${rh.messages} messages without user input (messages ${rh.start}-${rh.end})`,
      details: rh,
    });
  }
  
  // Sort by severity
  const severityOrder = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
  
  return {
    metrics: {
      totalMessages: messages.length,
      toolCalls: toolCallCount,
      uniqueTools: Object.keys(toolStats).length,
      errors: errorCount,
      estimatedTokens: totalTokens,
    },
    toolStats,
    loops,
    errors,
    longChains,
    rabbitHoles,
    issues,
  };
}
