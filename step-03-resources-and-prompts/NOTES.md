# Step 03 notes: Resources and Prompts

Live server: _(to fill in after deploying)_
Route: _(to fill in)_
Hours: in class ___ · at home ___ · total ___

## What I built and how to run it

_(to fill in)_

## My decisions

_(to fill in)_

## Why MCP prompts are rarely used today, and how a skill differs

An MCP prompt is a message template that a person must find and pick, often from a menu. Prompts are still in the MCP spec, but few servers offer them. If an app doesn't show prompts, or the user doesn't know one exists, it never runs.

A skill is a set of instructions that teaches the model how to do a job. A server can offer skills over MCP (step 10).

| | Prompt | Skill over MCP |
|---|---|---|
| **Who picks it** | The user | Usually the model, from the skill's name and description. The user can pick it too, if the app allows that. |
| **When it loads** | When the user runs it | The app sees a short description first. The full instructions load only when needed, and the app may ask the user to approve them. |

**Why a skill works better across clients:** the user doesn't have to find a menu or retype instructions. Every app that supports skills gets the same instructions from the server, and we update them in one place.

**The limit today:** skills over MCP is a new extension, and not every app supports it yet. So the tools must still work well without it.

## Tool, resource or prompt?

| Feature | What it is | Who decides to use it | Why that fits |
|---|---|---|---|
| `create_note` | Tool | Model | It changes data when the user asks to save something. |
| `delete_note` | Tool | Model | It removes data for good. Its `destructiveHint` tells the app to be careful, for example by asking first. |
| `list_notes` | Tool | Model | The model picks the filters and pages through the results. |
| `get_note` | Tool | Model | The model reads a note it found during a task. |
| Resource list and `note://{id}` | Resource | App or user | Someone attaches a note they already want. It only reads. |
| `summarize_notes` | Prompt | User | It starts a repeated task. It only returns a message; the tools do the work. |

When notes are created or deleted, the list-changed notice tells listening apps to refresh the resource list.

**What should move**

- **Now: nothing.** `get_note` and `note://{id}` return the same note on purpose. The model can't attach a resource itself, and some apps show only tools.
- **In step 10: `summarize_notes`.** It is a list of steps for using the tools, which is what a skill is for. The model could then pick it when someone asks for a summary in their own words.
- **Never: `create_note` and `delete_note`.** They change data, so they must stay tools.

## Practice

Practice: _(to fill in)_

## Reflection

- What I learned:
- What was hard, and how I got past it:
- What I will learn next on my own:
