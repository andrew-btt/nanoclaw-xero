---
name: xero
description: Xero accounting CLI — create expenses, manage contacts, upload receipts
type: container
---

# Xero CLI

The `xero` command is available in your container environment. Use it via the Bash tool to interact with Xero. All commands output single-line JSON. Exit code 0 = success, 1 = failure.

Requires `XERO_CLIENT_ID` and `XERO_CLIENT_SECRET` to be set in the environment (injected automatically by NanoClaw).

## Commands

### List contacts
```bash
xero list-contacts [--name <search>]
```
Returns matching contacts. Use `--name` to filter by vendor name (case-insensitive substring match).

### Create contact
```bash
xero create-contact --name <name>
```
Creates a new contact (vendor). Returns `contactId`.

### Create expense (bill)
```bash
xero create-expense \
  --contact-id <id> \
  --date <YYYY-MM-DD> \
  --account-code <code> \
  --description <text> \
  --amount <ex-GST amount> \
  --tax-type <INPUT2|NONE>
```
Creates a draft ACCPAY invoice (expense bill). Returns `invoiceId`.
- `--tax-type INPUT` = GST on Expenses (10%) — default
- `--tax-type EXEMPTEXPENSES` = GST-free expenses

### List expense accounts
```bash
xero list-accounts
```
Returns all expense accounts with their codes and names.

### List tax rates
```bash
xero list-tax-rates
```
Returns all tax rates with their `taxType` identifiers.

### Attach receipt to a bill
```bash
xero attach-receipt <invoice-id> <file-path>
```
Uploads a file as an attachment to an existing Xero bill. Supports jpeg, png, pdf, gif, heic.

## Example workflow

```bash
# 1. Find or create vendor
xero list-contacts --name "Woolworths"
xero create-contact --name "Woolworths"

# 2. Create the expense (ex-GST amount)
xero create-expense \
  --contact-id "abc-123" \
  --date 2026-04-03 \
  --account-code 453 \
  --description "Woolworths - office supplies" \
  --amount 43.18 \
  --tax-type INPUT2

# 3. Attach receipt image
xero attach-receipt "invoice-id-here" /workspace/group/attachments/receipt.jpg
```
