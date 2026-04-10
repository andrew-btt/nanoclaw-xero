#!/usr/bin/env node
// xero - Xero API CLI for NanoClaw agent containers
// Usage: xero <command> [options]
// All output is single-line JSON. Exit 0 on success, 1 on failure.

import { readFileSync } from 'fs';
import { basename } from 'path';

const BASE_URL = 'https://api.xero.com/api.xro/2.0';
const TOKEN_URL = 'https://identity.xero.com/connect/token';
const CONNECTIONS_URL = 'https://api.xero.com/connections';

const MIME_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  pdf: 'application/pdf',
  gif: 'image/gif',
  heic: 'image/heic',
};

function fail(error, extra = {}) {
  console.log(JSON.stringify({ success: false, error, ...extra }));
  process.exit(1);
}

async function getToken() {
  const clientId = process.env.XERO_CLIENT_ID;
  const clientSecret = process.env.XERO_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    fail('XERO_CLIENT_ID and XERO_CLIENT_SECRET must be set');
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=accounting.transactions%20accounting.contacts%20accounting.settings.read%20accounting.attachments',
  });

  if (!res.ok) {
    const text = await res.text();
    fail(`Token request failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  return data.access_token;
}

async function getTenantId(token) {
  const res = await fetch(CONNECTIONS_URL, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const text = await res.text();
    fail(`Connections request failed: ${res.status} ${text}`);
  }

  const connections = await res.json();
  if (!connections.length) {
    fail('No Xero tenants connected');
  }

  return connections[0].tenantId;
}

async function xeroGet(path, token, tenantId) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Xero-tenant-id': tenantId,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const text = await res.text();
    fail(`GET ${path} failed: ${res.status} ${text}`, { statusCode: res.status });
  }

  return res.json();
}

async function xeroPost(path, body, token, tenantId) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Xero-tenant-id': tenantId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    fail(`POST ${path} failed: ${res.status} ${text}`, { statusCode: res.status });
  }

  return res.json();
}

// Parse simple --flag value args into an object
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      args[key] = argv[i + 1];
      i++;
    } else {
      args['_' + (args._count = (args._count || 0) + 1)] = argv[i];
    }
  }
  return args;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);

  if (!command) {
    fail('Usage: xero <command> [options]\nCommands: list-contacts, create-contact, create-expense, list-accounts, list-tax-rates, attach-receipt');
  }

  const token = await getToken();
  const tenantId = await getTenantId(token);

  switch (command) {
    case 'list-contacts': {
      const args = parseArgs(rest);
      let path = '/Contacts';
      if (args.name) {
        const escaped = args.name.replace(/"/g, '\\"').toLowerCase();
        path += `?where=Name.ToLower().Contains("${escaped}")`;
      }
      const data = await xeroGet(path, token, tenantId);
      console.log(JSON.stringify({
        success: true,
        contacts: (data.Contacts || []).map(c => ({
          contactId: c.ContactID,
          name: c.Name,
          status: c.ContactStatus,
        })),
      }));
      break;
    }

    case 'create-contact': {
      const args = parseArgs(rest);
      if (!args.name) fail('--name is required');
      const data = await xeroPost('/Contacts', { Contacts: [{ Name: args.name }] }, token, tenantId);
      const contact = data.Contacts?.[0];
      console.log(JSON.stringify({
        success: true,
        contactId: contact?.ContactID,
        name: contact?.Name,
      }));
      break;
    }

    case 'create-expense': {
      const args = parseArgs(rest);
      const missing = ['contact-id', 'date', 'account-code', 'description', 'amount'].filter(k => !args[k]);
      if (missing.length) fail(`Missing required args: ${missing.map(k => '--' + k).join(', ')}`);

      const taxType = args['tax-type'] || 'INPUT';
      const amountExGst = parseFloat(args.amount);

      const body = {
        Invoices: [{
          Type: 'ACCPAY',
          Contact: { ContactID: args['contact-id'] },
          Date: args.date,
          DueDate: args.date,
          LineItems: [{
            Description: args.description,
            AccountCode: args['account-code'],
            UnitAmount: amountExGst,
            TaxType: taxType,
          }],
          Status: 'DRAFT',
        }],
      };

      const data = await xeroPost('/Invoices', body, token, tenantId);
      const invoice = data.Invoices?.[0];
      console.log(JSON.stringify({
        success: true,
        invoiceId: invoice?.InvoiceID,
        invoiceNumber: invoice?.InvoiceNumber,
        total: invoice?.Total,
        status: invoice?.Status,
      }));
      break;
    }

    case 'list-accounts': {
      const data = await xeroGet('/Accounts?where=Class%3D%3D%22EXPENSE%22', token, tenantId);
      console.log(JSON.stringify({
        success: true,
        accounts: (data.Accounts || []).map(a => ({
          code: a.Code,
          name: a.Name,
          type: a.Type,
        })),
      }));
      break;
    }

    case 'list-tax-rates': {
      const data = await xeroGet('/TaxRates', token, tenantId);
      console.log(JSON.stringify({
        success: true,
        taxRates: (data.TaxRates || []).map(t => ({
          name: t.Name,
          taxType: t.TaxType,
          rate: t.EffectiveRate,
          status: t.Status,
        })),
      }));
      break;
    }

    case 'attach-receipt': {
      const args = parseArgs(rest);
      const invoiceId = args._1;
      const filePath = args._2;

      if (!invoiceId || !filePath) {
        fail('Usage: xero attach-receipt <invoice-id> <file-path>');
      }

      const filename = basename(filePath);
      const ext = filename.split('.').pop()?.toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      let fileBytes;
      try {
        fileBytes = readFileSync(filePath);
      } catch (e) {
        fail(`Cannot read file: ${filePath} — ${e.message}`);
      }

      const res = await fetch(`${BASE_URL}/Invoices/${invoiceId}/Attachments/${encodeURIComponent(filename)}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Xero-tenant-id': tenantId,
          'Content-Type': contentType,
          Accept: 'application/json',
        },
        body: fileBytes,
      });

      if (!res.ok) {
        const text = await res.text();
        fail(`attach-receipt failed: ${res.status} ${text}`, { statusCode: res.status });
      }

      const data = await res.json();
      const attachment = data.Attachments?.[0];
      console.log(JSON.stringify({
        success: true,
        filename: attachment?.FileName || filename,
        attachmentId: attachment?.AttachmentID,
        invoiceId,
      }));
      break;
    }

    default:
      fail(`Unknown command: ${command}\nCommands: list-contacts, create-contact, create-expense, list-accounts, list-tax-rates, attach-receipt`);
  }
}

main().catch(e => fail(e.message));
