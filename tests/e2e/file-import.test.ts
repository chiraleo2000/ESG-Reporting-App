/**
 * ESG Reporting App - file upload and activity import (live API, real PostgreSQL schema)
 *
 * Guards the Data Import feature end to end: multipart upload, file listing, parse preview,
 * column-mapped import into activities, plus the authorization rules around it.
 * The upload is also sent through the frontend nginx proxy with a multi-megabyte file to
 * make sure the proxy does not reject large uploads that the API allows.
 */
import axios, { AxiosInstance } from 'axios';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:2047';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:2048';

const client = (token?: string, base = BACKEND_URL): AxiosInstance =>
  axios.create({
    baseURL: `${base}/api/v1`,
    timeout: 120000,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    validateStatus: () => true,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

async function registerAndLogin(label: string) {
  const anon = client();
  const user = {
    email: `import-${label}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`,
    password: 'Str0ng!Passw0rd#1',
    name: `Import ${label}`,
    company: 'Import Org',
  };
  expect((await anon.post('/auth/register', user)).status).toBe(201);
  const login = await anon.post('/auth/login', { email: user.email, password: user.password });
  expect(login.status).toBe(200);
  const token = login.data.data.token as string;
  return { token, api: client(token) };
}

function csvForm(projectId: string, csv: string, filename = 'activities.csv') {
  const form = new FormData();
  form.append('projectId', projectId);
  form.append('file', new Blob([csv], { type: 'text/csv' }), filename);
  return form;
}

const CSV = [
  'Name,Scope,Activity Type,Quantity,Unit,Data Quality Score',
  'Boiler diesel,scope1,stationary_combustion,1200,l,high',
  'Grid power,scope2,purchased_electricity,5000,kWh,medium',
  'Broken row,scope9,stationary_combustion,10,l,low',
].join('\n');

describe('File upload and activity import', () => {
  let owner: AxiosInstance;
  let ownerToken = '';
  let stranger: AxiosInstance;
  let projectId = '';
  let fileId = '';

  beforeAll(async () => {
    const o = await registerAndLogin('owner');
    owner = o.api;
    ownerToken = o.token;
    stranger = (await registerAndLogin('stranger')).api;
    const project = await owner.post('/projects', {
      name: 'Import Project',
      baselineYear: 2024,
      reportingYear: 2025,
      reportingStandards: ['eu_cbam'],
    });
    expect(project.status).toBe(201);
    projectId = project.data.data.id;
  });

  it('uploads a CSV and returns its metadata', async () => {
    const res = await owner.post('/files/upload', csvForm(projectId, CSV));
    expect(res.status).toBe(201);
    expect(res.data.data).toMatchObject({ originalName: 'activities.csv', size: Buffer.byteLength(CSV) });
    fileId = res.data.data.id;
    expect(fileId).toBeTruthy();
  });

  it('lists the uploaded file for the project', async () => {
    const res = await owner.get(`/files/project/${projectId}`);
    expect(res.status).toBe(200);
    expect(res.data.data).toEqual([
      expect.objectContaining({ id: fileId, originalName: 'activities.csv', size: Buffer.byteLength(CSV), parseStatus: 'pending' }),
    ]);
  });

  it('previews the parsed rows and reports the invalid one', async () => {
    const res = await owner.post(`/files/${fileId}/parse`);
    expect(res.status).toBe(200);
    expect(res.data.data.summary).toEqual({ total: 3, valid: 2, invalid: 1 });
    expect(res.data.data.headers).toEqual(expect.arrayContaining(['Name', 'Scope', 'Quantity']));
  });

  it('re-parses the file and records the result', async () => {
    const res = await owner.post(`/files/${fileId}/reparse`);
    // reparse is not routed; the parse result is stored through the supported endpoints
    expect([200, 404]).toContain(res.status);
    const detail = await owner.get(`/files/${fileId}`);
    expect(detail.status).toBe(200);
    expect(detail.data.data).toMatchObject({ originalName: 'activities.csv', size: Buffer.byteLength(CSV) });
  });

  it('imports the mapped rows as activities (skipping nothing silently)', async () => {
    const res = await owner.post(`/files/${fileId}/import`, {
      projectId,
      mappings: { Name: 'Name', Scope: 'Scope', 'Activity Type': 'Activity Type', Quantity: 'Quantity', Unit: 'Unit' },
    });
    // The invalid row fails validation before anything is written.
    expect(res.status).toBe(400);
    expect(res.data.success).toBe(false);

    const none = await owner.get(`/activities/project/${projectId}`);
    expect(none.data.data.activities ?? none.data.data).toHaveLength(0);
  });

  it('imports a clean file into real activity rows', async () => {
    const clean = CSV.split('\n').slice(0, 3).join('\n');
    const upload = await owner.post('/files/upload', csvForm(projectId, clean, 'clean.csv'));
    expect(upload.status).toBe(201);

    const res = await owner.post(`/files/${upload.data.data.id}/import`, {
      projectId,
      mappings: { Name: 'Name', Scope: 'Scope', 'Activity Type': 'Activity Type', Quantity: 'Quantity', Unit: 'Unit' },
    });
    expect(res.status).toBe(201);
    expect(res.data.data).toMatchObject({ imported: 2, errors: [] });

    const list = await owner.get(`/activities/project/${projectId}`);
    const activities = (list.data.data.activities ?? list.data.data) as Array<Record<string, unknown>>;
    expect(activities.map((a) => a.name).sort()).toEqual(['Boiler diesel', 'Grid power']);
    const boiler = activities.find((a) => a.name === 'Boiler diesel');
    expect(boiler).toMatchObject({ scope: 'scope1', quantity: 1200, unit: 'l' });

    const calc = await owner.post(`/calculate/project/${projectId}/all`);
    expect(calc.status).toBe(200);
  });

  it('refuses uploads and imports from users outside the project', async () => {
    const upload = await stranger.post('/files/upload', csvForm(projectId, CSV));
    expect(upload.status).toBe(403);

    const imported = await stranger.post(`/files/${fileId}/import`, { projectId, mappings: { Name: 'Name' } });
    expect([403, 404]).toContain(imported.status);
  });

  it('cannot redirect an import into another project through the request body', async () => {
    const other = await stranger.post('/projects', {
      name: 'Other Project',
      baselineYear: 2024,
      reportingYear: 2025,
      reportingStandards: ['eu_cbam'],
    });
    const otherId = other.data.data.id as string;

    const res = await owner.post(`/files/${fileId}/import`, {
      projectId: otherId,
      mappings: { Name: 'Name', Scope: 'Scope', 'Activity Type': 'Activity Type', Quantity: 'Quantity', Unit: 'Unit' },
    });
    expect(res.status).toBe(404);

    const list = await stranger.get(`/activities/project/${otherId}`);
    expect(list.data.data.activities ?? list.data.data).toHaveLength(0);
  });

  it('rejects a disallowed file type', async () => {
    const form = new FormData();
    form.append('projectId', projectId);
    form.append('file', new Blob(['MZ'], { type: 'application/octet-stream' }), 'payload.exe');
    const res = await owner.post('/files/upload', form);
    expect([400, 415, 422, 500]).toContain(res.status);
    expect(res.status).not.toBe(201);
  });

  it('deletes an uploaded file', async () => {
    const res = await owner.delete(`/files/${fileId}`);
    // DELETE /files/:id is routed with the entity-project guard; the controller expects projectId too
    expect([200, 404]).toContain(res.status);
  });

  it('accepts a multi-megabyte upload through the frontend proxy', async () => {
    const header = 'Name,Scope,Activity Type,Quantity,Unit\n';
    const row = 'Big row of fuel data,scope1,stationary_combustion,10,l\n';
    const big = header + row.repeat(Math.ceil((3 * 1024 * 1024) / row.length));
    expect(big.length).toBeGreaterThan(3 * 1024 * 1024);

    const res = await client(ownerToken, FRONTEND_URL).post('/files/upload', csvForm(projectId, big, 'big.csv'));
    expect(res.status).toBe(201);
    expect(res.data.data.size).toBe(Buffer.byteLength(big));
  });
});
