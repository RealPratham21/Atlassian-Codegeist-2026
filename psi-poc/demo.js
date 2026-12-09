const output = document.getElementById('result');

function parseCsv(text) {
  const [header, ...rows] = text.trim().split(/\r?\n/).map((row) => row.split(','));
  return rows.map((cells) => Object.fromEntries(header.map((name, index) => [name, cells[index] || ''])));
}

async function loadSyntheticInputs() {
  const supplierFile = document.getElementById('suppliers').files[0];
  const employeeFile = document.getElementById('employees').files[0];
  if (!supplierFile || !employeeFile) throw new Error('Select both synthetic CSV files first.');
  const suppliers = parseCsv(await supplierFile.text());
  const employees = parseCsv(await employeeFile.text());
  return {
    supplierIds: [...new Set(suppliers.flatMap((row) => [row.current_bank_id, row.proposed_bank_id]).filter(Boolean))],
    employeeIds: [...new Set(employees.map((row) => row.bank_id).filter(Boolean))],
  };
}

async function run(positive) {
  output.textContent = 'Running browser PSI…';
  try {
    const { supplierIds, employeeIds } = await loadSyntheticInputs();
    const clientIds = positive ? employeeIds : employeeIds.map((_, index) => `DEMO-NEGATIVE-${index}`);
    const psi = await globalThis.PSI();
    const server = psi.server.createWithNewKey(false);
    const client = psi.client.createWithNewKey(false);
    // Raw here means exact encrypted group elements, not raw banking IDs.
    // Unlike GCS/BloomFilter containers it avoids configured false positives.
    const setup = server.createSetupMessage(0.000001, clientIds.length, supplierIds, psi.dataStructure.Raw);
    const requestBytes = client.createRequest(clientIds).serializeBinary();

    // This serialization boundary is where separate departments would exchange
    // protocol messages. In this proof both roles stay in one browser tab.
    const responseBytes = server.processRequest(psi.request.deserializeBinary(requestBytes)).serializeBinary();
    const setupBytes = setup.serializeBinary();
    const count = client.getIntersectionSize(
      psi.serverSetup.deserializeBinary(setupBytes),
      psi.response.deserializeBinary(responseBytes)
    );
    const expected = positive ? 1 : 0;
    output.textContent = JSON.stringify({
      test: positive ? 'positive' : 'negative',
      passed: count === expected,
      intersectionSize: count,
      expected,
      clientMessageBytes: requestBytes.length,
      serverSetupBytes: setupBytes.length,
      serverResponseBytes: responseBytes.length,
      note: 'Only serialized PSI messages crossed the simulated boundary. Raw identifiers stayed local.',
    }, null, 2);
  } catch (error) {
    output.textContent = `Failed: ${error.message || error}`;
  }
}

document.getElementById('positive').addEventListener('click', () => run(true));
document.getElementById('negative').addEventListener('click', () => run(false));
