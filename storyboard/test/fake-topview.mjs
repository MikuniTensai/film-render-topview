// Server MCP tiruan untuk uji integrasi. Bentuk jawaban meniru kontrak Canvas
// MCP Topview (references/canvas-mcp-api.md di plugin): sebagian tool menjawab
// dengan structuredContent, sebagian hanya teks JSON atau key=value, dan
// kegagalan bisnis ditandai isError dengan errorCode di teks.
import http from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';

export const DOWNLOAD_HOST = 'https://unduhan.test';

const structured = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const jsonText = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
const plainText = (text) => ({ content: [{ type: 'text', text }] });
const failure = (text) => ({ content: [{ type: 'text', text }], isError: true });

const MODELS = [
  {
    taskType: 'text_to_image',
    mediaType: 'image',
    model: 'seedream-5.5',
    displayName: 'Seedream 5.5',
    defaults: { resolution: '1K' },
    requiredParameters: ['aspectRatio'],
    parameterEnums: { aspectRatio: ['auto', '9:16', '1:1', '16:9'], resolution: ['1K', '2K'] },
    inputRoles: [],
  },
  {
    taskType: 'text_to_image',
    mediaType: 'image',
    model: 'imagen-4',
    displayName: 'Imagen 4',
    defaults: {},
    requiredParameters: ['aspectRatio'],
    parameterEnums: { aspectRatio: ['9:16', '1:1', '16:9'] },
    inputRoles: [],
  },
];

export async function startFakeTopview() {
  const state = {
    credit: 10,
    capabilityVersion: `sha256:${'a'.repeat(64)}`,
    canvases: [{ canvasId: 'canvas_lama', name: 'Canvas lama', createdAt: '2026-08-24 06:06:04', updatedAt: '2026-08-24 06:06:04' }],
    nodes: [], // { id, x, y, width, height }
    tasks: new Map(), // taskId -> { nodeId, polls, outcome }
    commands: new Map(), // commandId -> { nodeId, taskId }
    calls: [], // { name, args }
    downloadFailuresLeft: 0,
    pollsUntilDone: 2, // jumlah refresh sampai task selesai
    authHeaders: [],
  };

  function handleTool(name, args) {
    state.calls.push({ name, args });
    switch (name) {
      case 'topview_get_credit':
        return jsonText({ code: '200', message: 'Success', result: { remainCredit: state.credit, expiredTime: null } });
      case 'topview_estimate_task_credits': {
        const credits = args.req.resolution === '2K' ? 0.3 : 0.2;
        return jsonText({
          code: '200',
          message: 'Success',
          result: { taskType: 'text_to_image', billingMode: 'estimated', estimatedCredits: credits, estimatedPayableCredits: credits, count: 1 },
        });
      }
      case 'list_topview_canvases':
        return structured({ canvases: state.canvases, hasMore: false });
      case 'create_topview_canvas': {
        const canvas = { canvasId: `canvas_${state.canvases.length + 1}`, name: args.name };
        state.canvases.push(canvas);
        return structured(canvas);
      }
      case 'open_topview_canvas':
        return structured({ canvasId: args.canvasId, webLink: `https://www.topview.ai/canvas/${args.canvasId}` });
      case 'get_topview_canvas_generation_capabilities':
        return structured({ canvasId: args.canvasId, capabilityVersion: state.capabilityVersion, capabilities: MODELS });
      case 'get_topview_canvas_state':
        return structured({
          canvasId: args.canvasId,
          revision: state.nodes.length,
          nodes: state.nodes.map((node) => ({ ...node, type: 'image', parentId: null })),
        });
      case 'submit_topview_canvas_generation_task': {
        if (args.capabilityVersion !== state.capabilityVersion) {
          return failure(
            `errorCode=CAPABILITY_VERSION_EXPIRED message="Capability version expired" canvasId=${args.canvasId} retryable=true nextAction=refetch_capabilities`,
          );
        }
        const model = MODELS.find((item) => item.model === args.model);
        const allowed = model ? Object.keys(model.parameterEnums) : [];
        const bad = Object.entries(args.parameters || {}).find(
          ([key, value]) => !allowed.includes(key) || !model.parameterEnums[key].includes(value),
        );
        if (!model || bad || !args.prompt || !args.commandId || args.expectedRevision !== undefined) {
          return failure(`errorCode=PARAMETER_VALIDATION_FAILED message="Parameter tidak valid: ${bad ? bad[0] : 'model/prompt/commandId'}" retryable=false`);
        }
        const known = state.commands.get(args.commandId);
        if (known) return structured({ status: 'running', ...known, commandId: args.commandId });
        const nodeId = `node_gen_${state.nodes.length + 1}`;
        const taskId = `task_${state.tasks.size + 1}`;
        state.nodes.push({ id: nodeId, ...args.layout });
        state.tasks.set(taskId, { nodeId, polls: 0, outcome: /GAGAL/.test(args.prompt) ? 'fail' : 'success' });
        state.commands.set(args.commandId, { nodeId, taskId });
        state.credit = Math.round((state.credit - 0.2) * 100) / 100;
        return structured({ status: 'init', nodeId, taskId, commandId: args.commandId, revision: state.nodes.length, capabilityVersion: args.capabilityVersion });
      }
      case 'refresh_topview_canvas_generation_task': {
        const task = state.tasks.get(args.taskId);
        if (!task || task.nodeId !== args.nodeId) return failure('errorCode=TASK_NOT_FOUND message="Task tidak ditemukan" retryable=false');
        task.polls += 1;
        const head = `nodeId=${args.nodeId} taskId=${args.taskId} revision=${state.nodes.length}`;
        if (task.polls < state.pollsUntilDone) return plainText(`status=running ${head} updated=false`);
        if (task.outcome === 'fail') return plainText(`status=fail ${head} updated=true errorMessage="Konten ditolak oleh model"`);
        return plainText(`status=success ${head} updated=true mediaRef=analyzed_image/task/${args.taskId}/hasil.png`);
      }
      case 'download_topview_canvas_nodes': {
        if (state.downloadFailuresLeft > 0) {
          state.downloadFailuresLeft -= 1;
          return failure('errorCode=MEDIA_FORBIDDEN message="Tautan unduh belum siap" retryable=true');
        }
        return structured({
          downloadArtifacts: args.nodeIds.map((nodeId) => ({
            nodeId,
            type: 'image',
            url: `${DOWNLOAD_HOST}/${nodeId}.png?X-Amz-Signature=rahasia`,
            fileName: `${nodeId}.png`,
          })),
        });
      }
      default:
        return failure(`errorCode=UNKNOWN_TOOL message="Tool ${name} tidak dikenal"`);
    }
  }

  const httpServer = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    state.authHeaders.push(req.headers.authorization || null);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));

    // Tanpa sesi: satu Server dan satu transport per permintaan.
    const server = new Server({ name: 'topview-tiruan', version: '0.0.1' }, { capabilities: { tools: {} } });
    server.setRequestHandler(CallToolRequestSchema, (request) =>
      handleTool(request.params.name, request.params.arguments || {}),
    );
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  });

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  return {
    state,
    url: `http://127.0.0.1:${httpServer.address().port}/mcp`,
    callsTo: (name) => state.calls.filter((call) => call.name === name),
    close: () =>
      new Promise((resolve) => {
        httpServer.closeAllConnections();
        httpServer.close(resolve);
      }),
  };
}
