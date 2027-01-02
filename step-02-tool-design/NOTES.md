# Step 02 notes: Designing Good Tools

Live server: https://learn-mcp-step-02.aimon-mcp.workers.dev/mcp
Route: On my own   
Hours: in class 2 · at home 3 · total 5

## What I built and how to run it

For Step 02 we created a first feature that is account notes for sales reps. I focused on this step that model is able to call the right tool before we put in customer real data. I've intended to develop a server that is effectively described and specified tools that lead to right tool calling. I focused on best tool designing skill. Ive added four notes tools, KV structured Output, annotations and errors.

```bash
cd step-02-tool-design
npm install
npm run dev          # local Worker
npm test             # Vitest in the Workers runtime
npm run deploy       # cf deploy (Claude runs it, I approve)
```

## My decisions
• Storage choice (Workers KV vs. in-memory): I chose Cloudflare Workers KV instead of keeping notes in server memory so that data remains present across location and in different time.
• Tool annotations (destructiveHint: false on create_note): I intentionally left create_note marked as non-destructive because creating a brand-new record with a server-generated UUID does not overwrite or erase existing user data. In contrast, delete_note permanently removes data and requires destructiveHint: true so the host client knows to ask the user for confirmation.
• Separate tools vs. a single manage_notes tool: Rather than combining actions into one multi-purpose tool, I kept create_note, list_notes, and delete_note separate so each tool has a focused input schema and accurate safety annotations.
• Delete confirmation behavior (Prompt 5): When testing delete_note across hosts,  prompted me for confirmation before executing the deletion because of destructiveHint: true, whereas Claude and ChatGPT did not ask for confirmation.

## Tool selection test
Claude: 
Prompt 1: Remind me to call Ali on Monday about the June order. Put it down as a to-do." → `create_note`, kind `todo` 
Tool Picked: create_note

Prompt 2: Jot this down from today's meeting: Bilal agreed to a 5% discount on orders above 200 units." → `create_note`, kind `meeting`

Tool Picked: create_note

Prompt 3: What have I got saved so far?
Tool Picked: list_notes

Prompt 4: Show me the whole note about Bilal's discount.
Tool Picked: get_note

Prompt 5: I've called Ali, so I don't need that reminder any more. Get rid of it.
Tool Picked: delete_note 
Cluade: Executed Deletion
Chat GPT: Deletion

ChatGPT picked same
## Practice
Practice:  1B, 2B, 3A, 4D, 5A , 6B, 7D, 8A, 9C, 10D, 11A, 12C, 13D, 14C, 15B

## Reflection

- What I learned: I learned how to create tools, KV structured output, annotation and defining errors
- What was hard, and how I got past it: Practing more with edge cases so that model calls the right tool. 
- What I will learn next on my own: I will practice more on creating right tool, calling them rightly and handling cases to get the true results and managing errors. 
