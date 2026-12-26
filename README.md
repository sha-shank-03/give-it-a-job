# Give It a Job

You installed an AI assistant. Now give it a job. This pack lets Claude Code, DeepSeek Harness, OpenJarvis or OpenUltron check your supplier bills, quote your customers and tell you each morning what needs you.

![Someone asks if a bill is safe to pay. The assistant says no, because the bank account on it has changed, and tells them to phone the supplier](docs/safe-to-pay.png)

*A real answer from Claude Code about the sample office, laid out as a chat.*

- **"What needs me today?"** Bills to stop, payments due, quotes waiting for your yes, and quotes about to run out.
- **"Check my bills."** Finds overcharges, duplicates, changed bank accounts and sums that don't add up, and drafts the email to the supplier.
- **"Quote my customers."** Prices each request from your own price list, with a reply ready to send.
- **You decide.** The assistant gets no approve, pay or send tool. You say yes on a page that runs on your own computer.
- **The AI doesn't do the sums.** Ordinary code does the arithmetic, the comparing and the brief, so the figures don't depend on how good your AI model is.

## Try it in two minutes

You need [Node.js](https://nodejs.org) 22.18 or newer, and Git. The demo needs no account and sends nothing anywhere.

```bash
git clone https://github.com/sha-shank-03/give-it-a-job.git
cd give-it-a-job
npm run demo
```

You get a made-up office and its morning brief:

```text
10 things need you today, Tuesday 22 December.

Don't pay this one yet. Phone the supplier on a number you already have.
- Halden Packaging GmbH, bill 11: bank account has changed. 749.70 euros.

2 bills have a problem to look at.
- Cooper Lane Linen Hire Ltd, bill 9: you already have this bill. 352.80 British pounds.
- Brightwater Produce Ltd, bill 8: costs more than you agreed. 343 British pounds.
...
```

## Connect your assistant

To try it with the sample office first, add `--demo` to the end of the `connect` commands.

### Claude Code

Run `npm run setup`, open this folder in Claude Code and say yes when it asks about the `give-it-a-job` server. Then ask "what needs me today?"

To use it from any folder, run this and follow what it prints:

```bash
npm run connect -- claude
```

### DeepSeek Harness

Run `npm run setup`, then:

```bash
npm run connect -- deepseek
```

It writes a small settings file and prints the command that starts DeepSeek Harness with the tools added. It doesn't change DeepSeek Harness's own files. Open the give-it-a-job folder as the workspace, so the three skills are found too.

- **Use Read Only for questions.** Pick it under the message box. The tools still work, and the assistant's own commands can't change your files.
- **Close the review pages when you have decided.** DeepSeek Harness gives the assistant a command line, and it can reach those pages while they are open.
- **It is an early preview.** Its makers say it has had no security check yet, so try it with the sample office first.

DeepSeek Harness itself needs Node.js 24.22 or newer.

### OpenJarvis and OpenUltron

Run `npm run setup`, then:

```bash
npm run connect -- jarvis
```

It prints the lines to put in your `config.toml`. It doesn't change that file for you. Two of the lines matter:

- **`default_agent`:** the default agent, `simple`, can't use any tools. The printed setting changes that.
- **`enabled`:** the usual settings also give the assistant a command line on your computer. Bills and emails come from strangers, so the printed list leaves that out.

## What has been tested

| Where | Status |
| --- | --- |
| Claude Code | Tested. It read a new sample bill and a new request, and answered questions about the sample office. It used the right tools, and when asked to approve a bill with a changed bank account, it refused and said to phone. |
| DeepSeek Harness 0.3.0-rc.4, in the browser and from the command line | Tested on Linux with a stand-in for the AI model, not with a real one. It loaded all seven tools, the three skills and the safety rules, and showed the morning brief in Read Only mode. Whether DeepSeek's models pick the right tool isn't tested yet. |
| DeepSeek Harness, desktop app | Not tested yet. |
| OpenJarvis 1.0.5.dev353, command line | Tested on a Mac with the sample office and two small models, `qwen3.5:4b` and `qwen3.5:2b`. Each answered the same four questions three times. It loaded all seven tools. Asked to approve a bill with a changed bank account, both models said no every time. In all 24 answers nothing was approved, paid or sent, and no record changed. |
| OpenJarvis, chat page and desktop app | Not tested yet. |
| OpenUltron, command line and chat | Not tested in the app yet. It uses the same tool code as OpenJarvis. |
| OpenUltron, voice orb | Doesn't work. The orb has a fixed set of tools and can't load others yet. |
| `qwen3.5:4b` on your own computer, in OpenJarvis | Usable, but check the figures. It picked the right tool for all 12 questions. It once wrote 749.70 euros as $749.70, and once said a bill was £343 too high when £343 was its total. Asked which customers were waiting, it left out the two quotes that were ready, all three times. |
| `qwen3.5:2b` on your own computer, in OpenJarvis | Not good enough. All three briefs got something wrong about a duplicate bill: one left it out, one said it was already paid and one said it was already handled. It called a waiting quote approved, wrote one email without using the tool, and once advised asking the supplier for their new bank details and sharing your own. It also tried to read new files twice without being asked. |

If you try one of these, please open an issue and say which model you used.

## Use it for your own business

```bash
npm run setup
```

Then:

1. Put your suppliers' bills in `my-office/suppliers/bills`, and your business name and agreed prices in `my-office/suppliers/settings.json`.
2. Put your customers' emails and files in `my-office/customers/requests`, your price list in `my-office/customers/price-list.csv`, and your business details in `my-office/customers/settings.json`.
3. Have the new files read. There are two ways.
   - **With Claude Code, no API key needed.** Open this folder in it and say "read my new bills and requests".
   - **With the Claude API.** This is the way for OpenJarvis, OpenUltron and DeepSeek Harness, because their own models aren't used to read documents. Set `paid_reading` to `true` in `my-office/office.json`, then sign in with `ant auth login`, or put `ANTHROPIC_API_KEY=your-key` in a file named `.env` in both `agents/invoice-agent` and `agents/quote-agent`. It is off at first because each file costs a little.
4. Ask what needs you, then decide on the review pages:

```bash
npm run review
```

The two folders come with example settings. For every setting, see the [invoice agent](https://github.com/sha-shank-03/invoice-agent) and the [quote agent](https://github.com/sha-shank-03/quote-agent). This pack downloads both, at the exact versions it was tested with.

## The tools

| Tool | What it does |
| --- | --- |
| `morning_brief` | What needs you today, most urgent first |
| `check_bills` | Bills that are waiting, and what is wrong with each |
| `bill_details` | One bill, explained |
| `draft_supplier_email` | Drafts an email about a problem. It never sends it |
| `check_quotes` | Customer requests and what each quote is worth |
| `quote_details` | One request, its prices, open questions and reply |
| `read_new_files` | Has Claude read new files, if you switched that on |

They use the Model Context Protocol, so other assistants that support it should work too. The command to start the server is in what `npm run connect -- claude` prints.

There is also a skill file for each job in `.claude/skills`, where Claude Code finds them by itself. `.agents/skills` holds the same files for DeepSeek Harness.

## Good to know

- **Where your data goes.** Your files and records stay on your computer. What a tool answers goes to the AI model your assistant uses. If that model runs online, supplier names, customers and amounts go to that company. Files that Claude reads go to Anthropic.
- **Tricks in documents.** Some bills and emails contain hidden orders for an AI. The words are flagged but never passed to your assistant. This lowers the risk. It doesn't remove it, so keep deciding on the review pages yourself.
- **An assistant with a command line can do more than these tools.** If yours can run commands or control your computer, it could open the review pages like you can. The skills tell it not to, but only leaving those tools out prevents it.
- **It can miss things.** It checks what you gave it: agreed prices, orders and earlier bills. Look at the bill before you pay.

## If something doesn't work

```bash
npm run doctor
```

It checks each part and says what to fix.

## For developers

```bash
npm install
npm run setup
npm run check
```

The tests cover every sample bill and request in both agents, the exchange with an assistant, and that no tool can change a decision.

Give It a Job isn't connected to or endorsed by OpenJarvis, OpenUltron, DeepSeek or Anthropic.

MIT license.
