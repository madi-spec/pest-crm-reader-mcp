# Pest CRM Reader

**Ask your AI assistant about your own customers, visits, invoices and routes. Read-only. Works with the FieldRoutes API, using your own API key.**

**Questions or ideas?** [Ask a question](https://github.com/madi-spec/pest-crm-reader-mcp/issues/new?template=question.yml) · [Ask for a feature](https://github.com/madi-spec/pest-crm-reader-mcp/issues/new?template=feature_request.yml) · [Tell us you use it](https://github.com/madi-spec/pest-crm-reader-mcp/issues/new?template=we_use_it.yml) · [Q&A page](https://github.com/madi-spec/pest-crm-reader-mcp/discussions/categories/q-a). You need a free GitHub login, and anyone can read what you write, so leave out your API key and customer details.

![Claude answering an owner's question about a customer's balance and next visit, and declining to move the visit because the connector only reads](docs/screenshot.png)

*Claude's words are copied from a real chat with a FieldRoutes test account (the customer is test data). The box around them is a simplified drawing, not Claude's own screen.*

> **At a glance**
> - **What it is:** a small add-on (an [MCP](https://modelcontextprotocol.io) connector) that your AI app runs on your own computer. It lets the assistant look things up in your FieldRoutes data with your own API key.
> - **What it costs:** the connector is free and open source (MIT). Your FieldRoutes plan, fees and API limits still apply.
> - **What it cannot do:** change anything. It cannot book, move, cancel, edit, bill or delete.
> - **Who sets it up:** you can, with no coding. In Claude Desktop it is one file and about 5 minutes, once you have a FieldRoutes API key. Getting the key from FieldRoutes support can take a few business days, so ask for it first (see [What you need](#what-you-need)). Other AI apps take about 20 minutes and a few typed commands. You can also hand this page to whoever looks after your computers.
> - **Where it works:** only in the app you set it up in, on that computer, while the app is open. In Claude, that is the Claude Desktop app. It does not appear on claude.ai in a web browser or in the Claude phone app. Each computer needs its own setup.

## Try it first, no key needed

When you [install the connector](#install-in-claude-desktop), type `demo` in **Company subdomain**. Leave **API key** and **API token** empty and save. Ask the sample questions below. The answers come from made-up records on your computer. The connector never contacts FieldRoutes in this mode.

To use your own records, replace `demo` in the connector settings with your company's subdomain, enter your FieldRoutes API key and token, and save. Restart your AI app and start a new chat.

**Where your data goes.** The connector runs on your own computer. It keeps your API key there and uses it to sign in directly to your company's FieldRoutes account. Your AI app sends your question and the records it looks up to its AI provider as part of the chat. We receive none of your keys, questions or records.

Use a key issued to your company for the offices you are authorized to read. Before connecting, check that your FieldRoutes agreement covers this use and that your company permits the AI provider to handle the records you ask about. Keep your admin login private. Use, keep and share records only as your agreement permits. See the [FieldRoutes Terms of Service, sections 3.F and 4.A](https://www.fieldroutes.com/terms-of-service).

Once it is connected, you can ask things like:

> - *"Who owes us the most right now?"*
> - *"Which customers named Garcia owe us money?"*
> - *"What's on Martha's route tomorrow?"*
> - *"When was the Smiths' last service, and who did it?"*
> - *"How many appointments do we have on each route Friday?"*
> - *"What plan is customer 10482 on, and when is their next service?"*

> **Unofficial: not affiliated with or endorsed by FieldRoutes or ServiceTitan.** "FieldRoutes" is used only to say which API it works with. Your use of the FieldRoutes API is governed by your own agreement with FieldRoutes; you are responsible for following it.

**Jump to:** [Install in Claude Desktop](#install-in-claude-desktop) · [Check that it works](#check-that-it-works) · [Other AI apps and Claude Code](#other-ai-apps-and-claude-code-build-it-yourself-about-20-minutes) · [Troubleshooting](#troubleshooting) · [Your data and your keys](#your-data-and-your-keys)

---

## Before you connect: two risks

1. **Customer records hold text other people typed**, such as notes. If your assistant also has tools that send email or browse the web, that text could try to steer it into sending your data somewhere. Use this connector in an AI app where those tools are turned off, or where the app asks you before using them. In Claude Desktop, click **+** in the message box and switch off anything that can browse the web or send email or messages while you use this connector. If Claude asks to use one of those during a chat about customers, don't allow it.
2. **Where your API key is kept.** In Claude Desktop, with the one-click file below, your key and token are kept in your computer's secure storage (Keychain on a Mac, Credential Manager on Windows). In other AI apps they sit in that app's settings file, in plain text, on your computer, and anyone who can open that file can read them. Either way, use a separate key just for this connector (see below). If the computer is lost or shared, turn that key off in FieldRoutes if your admin screens allow it, or ask FieldRoutes support to turn it off.

## What you need

1. **A FieldRoutes API key and token.** Ask FieldRoutes support for these first: the reply can take a few business days, and your FieldRoutes plan may need API access added. Send them this message from the email address on your FieldRoutes account (fill in the brackets):

   > Please create a new API key and token for [company name], FieldRoutes address [acmepest].pestroutes.com. We will use it only to read our own data: customers, appointments, subscriptions, tickets (invoices), routes, employees, offices and service types. If the key can be limited to reading, please do that. It needs to see all of our offices. This key is only for one read-only tool, so please keep the keys our other tools use as they are.

   If your FieldRoutes admin screens let you make keys yourself, you can make one there instead: a new key just for this connector, limited to reading if FieldRoutes allows it, that can see all your offices (a key may see only one office).

2. **Your FieldRoutes subdomain.** It's the first part of the address you sign in at. For `acmepest.pestroutes.com` (or `acmepest.fieldroutes.com`), the subdomain is `acmepest`. Pasting the whole address also works.
3. **Claude Desktop**, signed in, on a Mac or a Windows PC. Download it free from [claude.ai/download](https://claude.ai/download). Desktop extensions work in Claude Desktop when you are signed in. On a Team or Enterprise plan, your organization's owner can turn them off or limit them (see [Troubleshooting](#troubleshooting)).

Using a different AI app, or Claude Code? Skip to [Other AI apps and Claude Code](#other-ai-apps-and-claude-code-build-it-yourself-about-20-minutes).

## <a name="install-in-claude-desktop-one-click-about-5-minutes"></a>Install in Claude Desktop

Setup takes about 5 minutes once you have your API key and token. Claude Desktop includes Node.js, so you can install the connector from one file without typing commands or editing settings files.

**Step 1. Download the connector file.**
Click **[Download pest-crm-reader.mcpb](https://github.com/madi-spec/pest-crm-reader-mcp/releases/latest/download/pest-crm-reader.mcpb)**. You can also open the [Releases page](https://github.com/madi-spec/pest-crm-reader-mcp/releases/latest) and click `pest-crm-reader.mcpb` under **Assets**.
- Leave the file as it is. Don't unzip it or rename it.
- If your browser asks whether to keep the file, keep it. In Microsoft Edge, click the three dots (**…**) next to the download, choose **Keep**, then **Show more** and **Keep anyway**.

*You should see:* `pest-crm-reader.mcpb` in your **Downloads** folder.

**Step 2. Open it with Claude and click Install.**
Double-click `pest-crm-reader.mcpb`. Claude Desktop opens and shows Pest CRM Reader with an **Install** button. Click **Install**, then confirm.
- **On Windows,** double-clicking may show a box titled **Select an app to open this .mcpb file** instead, with Claude not in the list. Don't pick an app there: close the box and install from Settings (next point).
- **If double-clicking does not open Claude:** in Claude Desktop, click your initials or name in the lower left corner and choose **Settings**. Go to **Desktop app** and click **Manage** next to **Extensions** (in the older layout: **Settings > Extensions**). Click **Advanced settings**, find the **Extension Developer** section, click **Install Extension…** and choose the file. You can also drag the file onto that **Extensions** page.
- Claude may show a warning before it installs a file you downloaded yourself. That is expected here. Go ahead only if you downloaded the file from this page.

*You should see:* Claude asking for three settings (the next step).

**Step 3. Enter your three settings.**
For made-up data, enter only `demo` as the subdomain and save. For your own records, fill in all three boxes and save.

| Box | What to enter |
|---|---|
| **Company subdomain** | Your subdomain, like `acmepest`. Pasting the whole sign-in address also works. |
| **API key** | The API key you got from FieldRoutes. |
| **API token** | The API token that came with that key. |

Claude keeps the key and the token in your computer's secure storage, not in a text file.

*You should see:* **Pest CRM Reader** listed on Claude's **Extensions** page (**Settings > Desktop app**, then **Manage** next to **Extensions**).

**Step 4. Make sure it is switched on.**
Start a new chat. Click the **+** button at the bottom left of the message box and hover over **Connectors** (some versions of Claude call it **Plugins**).

*You should see:* **Pest CRM Reader** in the list, switched on. If its switch is off, click it to turn it on. If it is not in the list, quit Claude completely and open it again:
- **Mac:** press **Cmd+Q**, then open Claude again.
- **Windows:** closing the window can leave Claude running in the background. Right-click the Claude icon near the clock, at the bottom right of the screen, and quit it from there. Then open Claude again.

## Check that it works

1. In a new chat, ask: **"List our offices."**
2. If Claude asks whether it may use Pest CRM Reader, allow it. You can choose **Always allow**: every tool in this connector only reads, so that only skips the question for lookups.
3. *You should see* your office (branch) names. That question uses one request.
4. Now ask a real question, like *"Who owes us the most right now?"*

If you see a message instead of an answer, find its words in [Troubleshooting](#troubleshooting). Claude often puts the connector's message in its own words. To get the exact wording, ask: "What exact message did Pest CRM Reader send back?"

---

## Other AI apps and Claude Code (build it yourself, about 20 minutes)

**Using Claude Desktop? Use the [one-click file](#install-in-claude-desktop) instead.** This part is for Claude Code, Cursor, Windsurf, VS Code and other apps that run MCP servers on your computer. You will type a few commands. Each step says what you should see.

### Step 1. Install Node.js 22 or newer

Go to [nodejs.org](https://nodejs.org). Download the version marked **LTS** and run the installer with the standard choices.

If you already have Node, check your version. Open a command window:
- **Windows:** press the Windows key, type `cmd` and press **Enter**. This opens **Command Prompt**.
- **Mac:** press **Cmd+Space**, type `Terminal` and press **Return**.

Type `node --version` and press Enter.

*You should see:* a version that starts with `v22` or a higher number, such as `v24` or `v26`. If it says something lower, or that `node` is not recognized, install Node from nodejs.org, then close the window and open a new one.

### Step 2. Download the code

Click **[Download the code as a ZIP](https://github.com/madi-spec/pest-crm-reader-mcp/archive/refs/heads/main.zip)**. This is the same as the green **Code** button > **Download ZIP** at the top of this page.
- **Windows:** right-click the ZIP in **Downloads**, choose **Extract All**, change the folder box to your **Documents** folder, and click **Extract**.
- **Mac:** double-click the ZIP in **Downloads** (Safari may already have done this for you), then drag the new folder into **Documents**.

*You should see:* a folder called **`pest-crm-reader-mcp-main`**. Open it: `package.json` and `README.md` are inside. If instead you see another folder with the same name, open that one. Use the folder that has `package.json` in it for every step below.

### Step 3. Open a command window in that folder

- **Windows:** with that folder open in File Explorer, click the address bar at the top, type `cmd` and press **Enter**. A **Command Prompt** window opens, already in the right folder. Use Command Prompt, not PowerShell: on many PCs PowerShell blocks the next step.
- **Mac:** open **Terminal** (press **Cmd+Space**, type `Terminal`, press **Return**). Type `cd` and a space, drag the `pest-crm-reader-mcp-main` folder from Finder onto the Terminal window, and press **Return**.

*You should see:* `pest-crm-reader-mcp-main` in the line where you type.

### Step 4. Build it

Type or paste these two lines, pressing Enter after each one:

```
npm install
npm run build
```

*You should see:*
- The first takes a minute or two. Near the end there is a line that starts with `added` and says how many packages were added. The lines after it, about funding, vulnerabilities or a newer npm, are normal, and so are lines that start with `npm warn` or `npm notice`. Don't run any command those lines suggest.
- The second shows two short lines that start with `>`, and nothing else.
- If either one shows `npm error`, see [Troubleshooting](#while-you-build-it-yourself).

### Step 5. Copy the connector's full path

You will paste this path into your AI app in the next step.
- **Windows:** in File Explorer, open the `dist` folder. Right-click `index.js` (Windows may show it as just `index`) and choose **Copy as path**. On Windows 10, hold **Shift** while you right-click. You get something like `"C:\Users\you\Documents\pest-crm-reader-mcp-main\dist\index.js"`. When you paste it, drop the outer quotes and change every `\` to `/`, like this: `C:/Users/you/Documents/pest-crm-reader-mcp-main/dist/index.js`.
- **Mac:** in Finder, open the `dist` folder and right-click `index.js`. Hold the **Option** key and choose **Copy "index.js" as Pathname**. You get something like `/Users/you/Documents/pest-crm-reader-mcp-main/dist/index.js`.

*You should see:* a path that ends in `pest-crm-reader-mcp-main/dist/index.js`, with forward slashes `/` and no quotes.

### Step 6. Connect your app

**Claude Code.** Paste this as one line, in any command window:

```
claude mcp add pest-crm-reader --scope user -e FIELDROUTES_SUBDOMAIN=acmepest -e FIELDROUTES_AUTH_KEY=your-api-key -e FIELDROUTES_AUTH_TOKEN=your-api-token -- node "PASTE-THE-PATH-FROM-STEP-5-HERE"
```

- Replace `acmepest`, `your-api-key`, `your-api-token` and the path with your own values.
- Keep the double quotes around the path: a Windows user folder with a space in its name would otherwise split it.
- It's one line, so it works the same in Command Prompt, PowerShell and Terminal. `--scope user` makes the connector available in every folder you use Claude Code in.
- Your key and token stay in this command window's history. On a Mac and in PowerShell that history is saved to a file, so this is one more reason to use a key made just for this connector.

Then start a new Claude Code session and type `/mcp`. Or, in any command window, run `claude mcp list`.

*You should see:* **pest-crm-reader** shown as connected. It connects even when a setting is empty or wrong, so also ask it one question, like "List our offices": if something is missing, the answer names it.

**Any other app that runs MCP servers.** Add a local (stdio) MCP server with the command `node`, the path from Step 5 as its argument, and the three settings. Most apps (Cursor, Windsurf and others) take it in this shape:

```json
{
  "mcpServers": {
    "pest-crm-reader": {
      "command": "node",
      "args": ["PASTE-THE-PATH-FROM-STEP-5-HERE"],
      "env": {
        "FIELDROUTES_SUBDOMAIN": "acmepest",
        "FIELDROUTES_AUTH_KEY": "your-api-key",
        "FIELDROUTES_AUTH_TOKEN": "your-api-token"
      }
    }
  }
}
```

- Put in your own subdomain, key, token and path. Keep the straight quotation marks `"` around every value.
- If the file already has other servers, add only the `"pest-crm-reader": { ... }` part inside its existing `"mcpServers"`, with a comma between two entries. A missing or extra comma stops every connector in that app.
- Some apps call the outer part something other than `mcpServers`. Your app's MCP help page shows where the entry goes.
- Save the file, then quit the app completely and open it again.

*You should see:* **pest-crm-reader** in your app's list of MCP servers or tools.

### Step 7. Check that it works

In a new chat, ask: **"List our offices."** Your app may ask whether it may use the tool first.

*You should see:* your office (branch) names. That question uses one request.

### Settings (build-it-yourself setup only)

The one-click Claude Desktop file asks for the first three and always uses the defaults for the rest. Here you can change the optional ones: add them to `env` in your app's settings, or as more `-e NAME=value` parts in the Claude Code command.

- **`FIELDROUTES_SUBDOMAIN`** (required)\
  Your subdomain, like `acmepest`. `acmepest.pestroutes.com` also works.
- **`FIELDROUTES_AUTH_KEY`** (required)\
  Your API key.
- **`FIELDROUTES_AUTH_TOKEN`** (required)\
  Your API token.
- **`PEST_READER_MIN_INTERVAL_MS`** (optional, default `1500`)\
  Least time between requests, in milliseconds. It can't go below 1000, which is 60 a minute.
- **`PEST_READER_MAX_REQUESTS`** (optional, default `300`)\
  Most requests each time the connector starts. At most 3000.
- **`PEST_READER_OFFICE_IDS`** (optional, default all offices)\
  Search only these offices, like `1,4`.

---

## Tools

| Tool | What it answers |
|---|---|
| `find_customers` | Find customers by name, phone, email, street address, zip, company name or id. Shows status, contact details, service address and balance owed. |
| `get_customer` | One customer's full record: contact details, service and billing address, balance owed and days owed, whether autopay is on, source, preferred technician, and dates added or cancelled. |
| `list_balances_owed` | Customers who owe money, biggest balance first, with the total owed. |
| `list_appointments` | Appointments in a date range (up to 31 days). You can narrow it to one customer, one technician's routes or one status. |
| `service_history` | A customer's completed services, newest first, with the technician, the notes left for the customer, and check-in and check-out times. |
| `list_subscriptions` | Service plans: service type, how often it is serviced and billed, charges and annual value, last and next service. |
| `list_invoices` | Invoices with totals and what is still owed, for one customer or an invoice date range. Shows only invoices with money still owed (unpaid or partly paid) unless you ask for all. |
| `routes_for_day` | One day's routes with each technician and how many appointments each route has. Can list the appointments too. |
| `list_technicians` | Technicians and their ids. |
| `list_offices` | Your offices (branches) and their ids. |

Money is in dollars. Dates are `YYYY-MM-DD` in your office's calendar. Every tool searches all the offices your key can see, unless you set `PEST_READER_OFFICE_IDS` (build-it-yourself setup only).

**What it can't see.** It reads customers, appointments, service plans, invoices, routes, technicians and offices. It does not read payments received, customer account notes, documents or leads.

## Limits

- A date range can be at most **31 days**.
- Lists show **10 to 25 rows** unless you ask for more (up to 50 or 100). The answer always says how many matched in all.
- FieldRoutes sends full records for the first 1,000 matches of a search. Balances, appointments, invoices and routes read the rest, up to 5,000, and say so if their numbers cover only part. Customer search, service history and service plans look at the first 1,000 only.
- If FieldRoutes asks it to slow down, an answer can take a minute or more.

## Gentle on your API allowance

FieldRoutes limits how many API requests a key can make each minute and each day. That allowance may be **shared with your other integrations**, so the connector is built to use as little of it as it can:

- It sends **one request at a time**, at most one every 1.5 seconds by default.
- It stops after **300 requests** each time your AI app starts it, by default. In the build-it-yourself setup you can change this with `PEST_READER_MAX_REQUESTS`.
- If FieldRoutes says the **per-minute** limit was reached, it waits and tries again, at most twice. If FieldRoutes sends back an empty server error, it tries once more after a second.
- If FieldRoutes says the **daily** allowance is used up, or **refuses the key**, the connector stops at once and sends nothing more until your AI app restarts it. It never keeps retrying.
- Office, technician and service-type names are read **once** and kept.

The first question after you open your AI app takes about 5 requests, a few more for a big list or one technician's appointments, because the connector reads your offices, technicians and service types. After that, most questions take 1 to 3, so the default 300 covers about 100 questions.

## Your data and your keys

- **The connector runs on your computer.** It talks only to your own `<subdomain>.pestroutes.com` address. Your keys and data never pass through any server of ours. It refuses to send your key to any other address.
- **Your keys are sent only to FieldRoutes, with each request.** The connector never writes the API key or token to its log, and it removes them from anything FieldRoutes sends back before your assistant sees it. Put each one in its own box: whatever is in the **Company subdomain** box shows up in Claude's log and in error messages. If a key or token is pasted there by mistake, the connector looks nothing up and does not repeat it. Replace that key anyway: send FieldRoutes support the message in [What you need](#what-you-need) and add "Please also turn off the key we got for this tool on [date], and only that key." When the new key and token come, put them in their boxes.
- **Your assistant sees whatever the tools return,** including customer names, addresses, phone numbers and balances. That data goes to whichever AI provider you use. Use an AI plan your company is comfortable trusting with customer data. On a personal (non-work) Claude plan, open **Settings > Privacy** and look at **Help improve our AI models**. Turn it off if you don't want chats that hold customer details used to train Claude.
- **Your assistant never sees the payment details FieldRoutes keeps on file:** card numbers, a card's last four digits or expiry date, bank account details, or customer portal login links. FieldRoutes sends some of these inside each customer record, and the connector leaves them out of every answer. It does say whether autopay is on and whether it uses a card or a bank account. Notes on a visit are passed on exactly as someone typed them, so anything typed into a note (even a card number) reaches your assistant.

## How read-only is enforced

FieldRoutes uses the same kind of request (`POST`) to read and to change data. Only the address decides which one happens: `/appointment/search` reads, and `/appointment/update` changes. So the connector enforces read-only with three checks in its code, plus a label:

1. **Only two actions exist in the code:** `search` and `get`. No create, update, cancel or delete action is written anywhere. A test scans the source and the build to check that this stays true.
2. **One place sends requests.** Before it sends anything, it checks the address against a short list of allowed reads. Anything else is refused without contacting FieldRoutes.
3. **No tool accepts a free address or action.** Each tool builds its own request in code.
4. **Every tool is labelled read-only** for your AI app (`readOnlyHint`). The app can show you this label; the lock itself is checks 1 to 3.

No tool here can reschedule, cancel or change anything, so your assistant cannot do it through this connector.

---

## Troubleshooting

Some of the connector's messages name its settings the way the build-it-yourself setup does. In Claude Desktop, `FIELDROUTES_SUBDOMAIN`, `FIELDROUTES_AUTH_KEY` and `FIELDROUTES_AUTH_TOKEN` are the **Company subdomain**, **API key** and **API token** boxes. Claude often puts the connector's message in its own words. To get the exact wording, ask: "What exact message did Pest CRM Reader send back?"

**To change a setting in Claude Desktop:** click your initials or name in the lower left corner, choose **Settings**, go to **Desktop app** and click **Manage** next to **Extensions**. Click **Pest CRM Reader** to review its settings, fix the box, save, then quit Claude completely and open it again (see [Install, Step 4](#install-in-claude-desktop)).

### In Claude Desktop

- **Claude says it can't see your FieldRoutes data, or answers without looking anything up**\
  Check that you are in the Claude Desktop app on the computer where you installed it (not a web browser or the phone app), that you started a new chat, and that **Pest CRM Reader** is switched on under **+ > Connectors**. Then ask again and name it: "Use Pest CRM Reader to list our offices."
- **Double-clicking the file does not open Claude, Windows asks which app to open it with, or there is no Install button**\
  Install it from Settings instead (Install, Step 2). Make sure Claude Desktop is up to date: on a Mac choose **Claude > Check for Updates**; on Windows choose **Help > Check for Updates**, or download Claude again from [claude.ai/download](https://claude.ai/download) and install it over the old one. If it still fails, download the file again: the first download may not have finished.
- **On a work (Team or Enterprise) Claude account: Extensions is missing from Settings, you can't install the file, or Pest CRM Reader shows Disabled and Not allowed in your current organization**\
  Your organization's owner may allow only approved extensions. They can add this file for your team: see Anthropic's guide [Enabling and using the desktop extension allowlist](https://support.claude.com/en/articles/12592343-enabling-and-using-the-desktop-extension-allowlist).
- **Pest CRM Reader is not in the + > Connectors list**\
  Quit Claude completely and open it again (Install, Step 4). If it is still missing, look on the **Extensions** page. If it is not there, install it again. If it is there, click it and check that it is switched on (not **Disabled**) and that the subdomain is `demo` or all three boxes are filled in.
- **Pest CRM Reader is switched off, or shows an error**\
  Switch it on under **+ > Connectors**. If it shows an error, check its three boxes (see "To change a setting" above). To see the exact reason, read its log (next item).
- **You want to read the log**\
  Open Claude's log folder. **Mac:** in Finder choose **Go > Go to Folder** and paste `~/Library/Logs/Claude`. **Windows:** paste `%LOCALAPPDATA%\Claude\logs` into the File Explorer address bar; if that folder does not exist, try `%APPDATA%\Claude\logs`. Open the newest file whose name starts with `mcp-server-` and names this connector. If you find a line with `not set up yet` (`cannot start` in version 0.2.0 and older), each line under it names one setting to fix.
- **"looks like an API key or token"**\
  The key or token was pasted into the **Company subdomain** box. That box is not kept in secure storage, so the key must be replaced. For now, put the subdomain, the key and the token each in its own box. Then ask FieldRoutes support for a new key: send the message in [What you need](#what-you-need) and add "Please also turn off the key we got for this tool on [date], and only that key." When the new key and token come, put them in the **API key** and **API token** boxes (see "To change a setting" above).
- **"must be your company's subdomain"**\
  The **Company subdomain** box holds something that is not a subdomain, such as a space, `www` or another website's address. Enter just the first part of the address you sign in to FieldRoutes at, like `acmepest`. A subdomain that is spelled wrong may show "Could not reach" or "refused the API key or token" instead (see [below](#messages-from-the-connector-any-app)).

### While you build it yourself

- **"running scripts is disabled on this system"**\
  You are in PowerShell. Use Command Prompt instead (Step 3).
- **"'npm' is not recognized"**\
  Node.js is not installed, or the window was opened before you installed it. Install Node (Step 1), close the window and open a new Command Prompt.
- **`npm error` while running `npm install`**\
  Check that `node --version` says `v22` or higher (Step 1) and that this computer is online. Then run `npm install` again.
- **Your app does not list pest-crm-reader at all**\
  The settings file has a typo, or the app was not fully quit. Open the file again and compare it with the example: every `{` has its `}`, every value is in straight quotes `"`, and there is a comma between two entries. Then quit the app completely and open it again.
- **The app's log says `spawn node ENOENT` or that it cannot find `node`**\
  The app cannot find Node.js. Quit the app completely and open it again: this is needed once after installing Node. If it still fails, replace `node` in the settings with Node's full path. On Windows that is usually `C:/Program Files/nodejs/node.exe`. On a Mac, type `which node` in Terminal and use what it prints.
- **The app's log says `Cannot find module`**\
  The path in the settings is wrong, or the build did not finish. Copy the path again (Step 5) and check that the `dist` folder has `index.js` in it.
- **Claude Code's `/mcp` shows pest-crm-reader as failed**\
  Check the path you typed. A wrong key or subdomain does not show here: ask a question and read the answer. To start over, run `claude mcp remove pest-crm-reader --scope user` and add it again (Step 6).

### Messages from the connector (any app)

- **"is not set up yet, so nothing was looked up"**\
  A setting is empty or holds something else than it should. The message names each one. In Claude Desktop, fix the box (see "To change a setting" above). In another app, correct the setting where you added the connector. Then quit the app completely, open it again and start a new chat.
- **"Could not reach … pestroutes.com"**\
  The subdomain is misspelled, or this computer is offline. Check it against the address you sign in to FieldRoutes at.
- **"refused the API key or token"**\
  Check the key, the token and the subdomain. If all three are right, ask FieldRoutes support to check that the key is turned on. Then quit your AI app completely and open it again. In Claude Code, start a new session.
- **"may not read this kind of record"**\
  Your key is not allowed to read that kind of record. Other questions still work. To get those answers too, ask FieldRoutes support to let this key read that kind of record.
- **"daily request allowance is used up"**\
  FieldRoutes resets it the next day. Quit your AI app completely and open it again then.
- **"used its 300 requests for this run"**\
  Quit your AI app completely and open it again; that starts a new run of 300. In the build-it-yourself setup you can also raise `PEST_READER_MAX_REQUESTS` (at most 3000).
- **Customers from only one office**\
  Ask "List our offices" to see which offices your key can see. If an office is missing, ask FieldRoutes support to let this key see it. In the build-it-yourself setup, also check `PEST_READER_OFFICE_IDS`.
- **"Stopped after an earlier error"**\
  An earlier question hit a refused key or the daily limit, and the connector stopped to protect your allowance. Fix that first (see those items above), then quit your AI app completely and open it again.
- **"FieldRoutes is limiting requests right now"**\
  FieldRoutes' per-minute limit was still hit after waiting. Your other integrations may share that limit. Wait a minute and ask again. If it happens often in the build-it-yourself setup, set `PEST_READER_MIN_INTERVAL_MS` to `3000`.
- **"something that is not JSON" or "answered HTTP …"**\
  FieldRoutes sent back something unexpected, often for a few minutes at a time. Try again later. If it keeps happening, check the subdomain.
- **"returned no offices for this key"**\
  FieldRoutes says this key can see no offices. Ask FieldRoutes support to let this key see your offices.

## Turn it off, remove it, or update it

**In Claude Desktop**
- **Turn it off for now:** click **+** in the message box, hover over **Connectors** and switch **Pest CRM Reader** off.
- **Remove it:** open the **Extensions** page (**Settings > Desktop app**, then **Manage** next to **Extensions**), click **Pest CRM Reader** and uninstall it from its page. Then have its key turned off: in FieldRoutes if your admin screens allow it, or by asking FieldRoutes support.
- **Update it:** download the newer `pest-crm-reader.mcpb` from the [Releases page](https://github.com/madi-spec/pest-crm-reader-mcp/releases/latest) and install it the same way (Install, Steps 1 and 2). A file you install yourself does not update on its own. If Claude asks for the three settings again, enter them as before.

**In Claude Code and other apps**
- **Remove it:** in Claude Code, run `claude mcp remove pest-crm-reader --scope user`. In other apps, delete the `pest-crm-reader` entry from the app's MCP settings, then quit the app completely and open it again. Then have the key turned off: in FieldRoutes if your admin screens allow it, or by asking FieldRoutes support.
- **Update it:** quit your AI app. Delete the old `pest-crm-reader-mcp-main` folder, then repeat Steps 2 to 4 with the new ZIP. The path stays the same, so your app's settings don't change. Open your app again.

**Hear about new versions:** click **Watch** at the top of this page, choose **Custom**, tick **Releases** and click **Apply**. This needs a free GitHub account.

## For developers

Building and testing need Node.js 22 or newer. The built connector itself runs on Node.js 20 or newer, which is what the one-click file asks Claude Desktop for.

```
npm install
npm run check          # type-check, build, and run the tests (no network, no keys needed)
npm run pack:desktop   # build pest-crm-reader.mcpb for Claude Desktop (needs bash)
```

To release a new version, raise the version number and run the [release workflow](.github/workflows/release.yml). It builds the file, tries it with no network and puts it on a draft release. The steps are at the top of that file.

The code is TypeScript in strict mode and uses the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) over stdio. The tests use made-up data only.

## License

MIT. See [LICENSE](LICENSE). Free to use, change and share.

---

Questions or a problem? [Ask here](https://github.com/madi-spec/pest-crm-reader-mcp/issues/new/choose).

Made by [xrai labs](https://xrailabs.ai). We build AI voice agents for pest control companies.

SERVICETITAN is a registered trademark of ServiceTitan, Inc. FieldRoutes is a trademark of its owner.
