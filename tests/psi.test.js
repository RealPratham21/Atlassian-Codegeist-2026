import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function parseCsv(text) {
  const [header, ...rows] = text.trim().split(/\r?\n/).map((row) => row.split(','));
  return rows.map((cells) => Object.fromEntries(header.map((name, index) => [name, cells[index] || ''])));
}

test('OpenMined PSI finds one synthetic match and rejects the negative set', async () => {
  const PSI = require('@openmined/psi.js');
  const psi = await PSI();
  const suppliers = parseCsv(await readFile(new URL('../datasets/supplier_banking_register.csv', import.meta.url), 'utf8'));
  const employees = parseCsv(await readFile(new URL('../datasets/employee_payroll_register.csv', import.meta.url), 'utf8'));
  const serverIds = [...new Set(suppliers.flatMap((row) => [row.current_bank_id, row.proposed_bank_id]).filter(Boolean))];
  const employeeIds = [...new Set(employees.map((row) => row.bank_id).filter(Boolean))];

  for (const [clientIds, expected] of [[employeeIds, 1], [employeeIds.map((_, index) => `DEMO-NEGATIVE-${index}`), 0]]) {
    const server = psi.server.createWithNewKey(false);
    const client = psi.client.createWithNewKey(false);
    const setupBytes = server.createSetupMessage(0.000001, clientIds.length, serverIds, psi.dataStructure.Raw).serializeBinary();
    const requestBytes = client.createRequest(clientIds).serializeBinary();
    const responseBytes = server.processRequest(psi.request.deserializeBinary(requestBytes)).serializeBinary();
    const count = client.getIntersectionSize(
      psi.serverSetup.deserializeBinary(setupBytes),
      psi.response.deserializeBinary(responseBytes)
    );
    assert.equal(count, expected);
    for (const bytes of [setupBytes, requestBytes, responseBytes]) {
      const message = Buffer.from(bytes).toString('latin1');
      assert.ok(!serverIds.some((id) => message.includes(id)));
      assert.ok(!clientIds.some((id) => message.includes(id)));
    }
  }
});
