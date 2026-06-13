import { ChatOllama } from "@langchain/ollama";
import { tool, createAgent } from "langchain";

const model = new ChatOllama({
  model: "qwen2.5:7b",
  baseUrl: "http://localhost:11434",
});

const getTimeTool = tool(
  () => new Date().toString(),
  {
    name: "get_current_time",
    description: "Returns the current server time",
  }
);

const agent = createAgent({
  model: model,
  tools: [getTimeTool],
});

const result = await agent.invoke({
  messages: [{ role: "user", content: "What time is it?" }],
});

// Print useful parts of the result
console.log({ output: result.output ?? result, structured: result.structuredResponse });