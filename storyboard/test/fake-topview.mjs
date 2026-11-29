// Server MCP tiruan untuk uji integrasi. Bentuk jawaban meniru kontrak Canvas
// MCP Topview (references/canvas-mcp-api.md di plugin): sebagian tool menjawab
// dengan structuredContent, sebagian hanya teks JSON atau key=value, dan
// kegagalan bisnis ditandai isError dengan errorCode di teks.
import fs from 'node:fs';
import http from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, McpError } from '@modelcontextprotocol/sdk/types.js';

export const DOWNLOAD_HOST = 'https://unduhan.test';
// Alamat PUT bertanda tangan dari prepare_topview_canvas_media_upload. Tes menjawabnya lewat `fake.handlePut`.
export const UPLOAD_HOST = 'https://unggah.test';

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
  // A0 (Nisa, 2026-11-25): Seedream 5.5 mendukung image_edit dengan reference_image 1 sampai 16.
  {
    taskType: 'image_edit',
    mediaType: 'image',
    model: 'seedream-5.5',
    displayName: 'Seedream 5.5',
    defaults: { resolution: '1K' },
    requiredParameters: ['aspectRatio'],
    parameterEnums: {
      aspectRatio: ['auto', '9:16', '3:4', '2:3', '1:1', '3:2', '4:3', '16:9', '21:9'],
      resolution: ['1K', '2K'],
    },
    inputRoles: [{ role: 'reference_image', mediaKinds: ['image'], min: 1, max: 16 }],
  },
  // storyboard_to_video juga mediaType image; tidak boleh muncul sebagai model panel.
  {
    taskType: 'storyboard_to_video',
    mediaType: 'image',
    model: 'gpt-image-2',
    displayName: 'GPT Image 2',
    generationKind: 'scene_storyboard',
    defaults: {},
    requiredParameters: [],
    parameterEnums: {},
    inputRoles: [{ role: 'reference_image', mediaKinds: ['image'], min: 0, max: 16 }],
  },
  // Model tanpa image_edit, untuk uji "model tidak menerima acuan".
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
  // A0: GPT Image 2 model gambar `preferred` Topview (1K, medium). Isi enum di sini tiruan, belum disalin dari capabilities asli.
  ...['text_to_image', 'image_edit'].map((taskType) => ({
    taskType,
    mediaType: 'image',
    model: 'gpt-image-2',
    displayName: 'GPT Image 2',
    preferred: true,
    defaults: { resolution: '1K', quality: 'medium' },
    requiredParameters: ['aspectRatio', 'quality', 'resolution'],
    parameterEnums: { aspectRatio: ['auto', '9:16', '1:1', '16:9'], resolution: ['1K', '2K'], quality: ['low', 'medium', 'high'] },
    inputRoles: taskType === 'image_edit' ? [{ role: 'reference_image', mediaKinds: ['image'], min: 1, max: 16 }] : [],
  })),
];

// Jawaban asli topview_get_generation_config untuk musik (S0, 25 Nov 2026, docs/s0-musik.md).
export const MUSIC_CONFIG = JSON.parse(fs.readFileSync(new URL('./fixtures/topview/music-config.json', import.meta.url), 'utf8')).result;

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

// Bentuk mengikuti A0 dan salinan capabilities hidup Uci (mockup/2026-11-25-model-video/cek/kapabilitas.mjs).
// Resolusi video berupa angka, seperti contoh submit di canvas-mcp-api.md 3.5.
export const VIDEO_MODELS = [
  {
    taskType: 'image_to_video',
    mediaType: 'video',
    model: 'seedance-2.5',
    displayName: 'Seedance 2.5',
    preferred: true,
    defaults: { duration: 30, resolution: 720, nativeAudio: true, draftMode: false },
    requiredParameters: ['duration', 'resolution'],
    parameterEnums: { duration: range(4, 30), resolution: [480, 720, 1080, 2160] },
    inputRoles: [
      { role: 'start_frame', mediaKinds: ['image'], min: 1, max: 1 },
      { role: 'end_frame', mediaKinds: ['image'], min: 0, max: 1 },
    ],
  },
  {
    taskType: 'text_to_video',
    mediaType: 'video',
    model: 'seedance-2.5',
    displayName: 'Seedance 2.5',
    preferred: true,
    defaults: { duration: 30, resolution: 720, aspectRatio: 'adaptive', nativeAudio: true, draftMode: false },
    requiredParameters: ['duration', 'resolution'],
    parameterEnums: { duration: range(4, 30), resolution: [480, 720, 1080, 2160], aspectRatio: ['adaptive', '9:16', '1:1', '16:9'] },
    inputRoles: [],
  },
  {
    taskType: 'video_edit',
    mediaType: 'video',
    model: 'seedance-2.5',
    displayName: 'Seedance 2.5',
    preferred: true,
    defaults: { duration: 30, resolution: 720, aspectRatio: 'adaptive', nativeAudio: true, draftMode: false },
    requiredParameters: ['duration', 'resolution'],
    parameterEnums: {
      duration: [-1, ...range(4, 30)],
      resolution: [480, 720, 1080, 2160],
      aspectRatio: ['adaptive', '9:16', '1:1', '16:9'],
      omniReferenceTaskType: ['auto', 'edit', 'extend'],
    },
    inputRoles: [
      { role: 'reference_video', mediaKinds: ['video'], min: 0, max: 1 },
      { role: 'reference_image', mediaKinds: ['image'], min: 0, max: 16 },
      { role: 'reference_audio', mediaKinds: ['audio'], min: 0, max: 16 },
    ],
    inputLimits: { maxVideoDurationSec: 30.2 },
  },
  // Ala Topview T1 (topview-t1.md): tanpa 480, tanpa draftMode, image_to_video tanpa aspectRatio.
  {
    taskType: 'image_to_video',
    mediaType: 'video',
    model: 'topview-t1',
    displayName: 'Topview T1',
    defaults: { duration: 30, resolution: 720, nativeAudio: true },
    requiredParameters: ['duration', 'resolution'],
    parameterEnums: { duration: range(4, 30), resolution: [720, 1080] },
    inputRoles: [
      { role: 'start_frame', mediaKinds: ['image'], min: 1, max: 1 },
      { role: 'end_frame', mediaKinds: ['image'], min: 0, max: 1 },
    ],
  },
  // Durasi bertingkat (radio di UI), dengan rasio, tanpa suara bawaan dan tanpa frame akhir.
  {
    taskType: 'image_to_video',
    mediaType: 'video',
    model: 'veo-uji',
    displayName: 'Veo Uji',
    defaults: { duration: 8, resolution: 720 },
    requiredParameters: ['duration', 'resolution'],
    parameterEnums: { duration: [4, 6, 8], resolution: [720, 1080], aspectRatio: ['9:16', '16:9'] },
    inputRoles: [{ role: 'start_frame', mediaKinds: ['image'], min: 1, max: 1 }],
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
    failMessage: 'Konten ditolak oleh model', // errorMessage task yang gagal (prompt memuat GAGAL)
    authHeaders: [],
    clientHeaders: [], // { client, version } dari X-Topview-Plugin-* per permintaan MCP
    expiredTokens: new Set(), // access token yang ditolak seperti token kedaluwarsa
    refreshOutcome: 'ok', // 'ok' | 'invalid_grant'
    nextAccessToken: 'token-segar',
    refreshRequests: [], // { grantType, refreshToken, clientId }
    models: structuredClone([...MODELS, ...VIDEO_MODELS]), // tes boleh mengubah batas acuan dan model
    subscribed: true, // false: submit ditolak "Please subscribe to generate." tanpa memotong kredit
    estimateMissing: false, // true: perkiraan tanpa angka
    estimateExtra: {}, // isian tambahan jawaban perkiraan, mis. { unlimitedApplied: true }
    // Log kredit tiruan; bentuk barisnya tebakan, belum disalin dari jawaban asli Topview.
    creditLogs: [], // { id, taskId, taskType, credit, createTime }
    creditLogMode: 'normal', // 'normal' | 'error' | 'duplicate' (dua baris per task) | 'hidden' (tanpa baris)
    assetProjection: 'projected', // status kartu aset baru; 'pending_projection' untuk uji menunggu
    uploads: 0,
    putKeys: new Set(), // objectKey yang PUT-nya berhasil
    putFailuresLeft: 0,
    // Laporan Ay 29 Nov 2026: node media yang baru dibuat tidak terbaca di get_topview_canvas_node_details. Isi N supaya
    // tiap node media baru disembunyikan dari N pembacaan detail pertama (Infinity: tidak pernah terbaca).
    mediaDetailsLag: 0,
    hiddenFromDetails: new Map(), // nodeId -> sisa pembacaan detail yang tidak memuatnya
    createMediaFailAfter: null, // angka N: N pembuatan node media berikutnya berhasil, lalu satu gagal (uji unggah gagal di tengah)
    mediaNoShortCode: false, // true: node media baru tanpa shortCode, di jawaban create maupun detail node (uji Vinka 29 Nov)
    musicConfig: structuredClone(MUSIC_CONFIG), // tes boleh mengganti model dan batasnya
    failWriteAt: null, // nomor panggilan tulis (mulai 1) yang ditolak tanpa efek, untuk uji Rapikan gagal di tengah
    writeCount: 0,
  };

  const findNode = (nodeId) => state.nodes.find((node) => node.id === nodeId);
  const SHORT_PREFIX = { character: 'chr', object: 'obj', environment: 'env', style: 'sty', custom: 'cus', product: 'prd' };

  /** Jawaban untuk PUT ke UPLOAD_HOST (dipanggil dari fetch tiruan di tes). */
  function handlePut(url, init = {}) {
    const key = new URL(url).searchParams.get('key');
    if (init.method !== 'PUT' || !key) return new Response('', { status: 405 });
    if (state.putFailuresLeft > 0) {
      state.putFailuresLeft -= 1;
      return new Response('', { status: 503 });
    }
    state.putKeys.add(key);
    return new Response('', { status: 200 });
  }

  // Aturan reference-resolution.md: input bertipe canvas_node, jumlah sesuai role,
  // dan tiap <<@shortCode>> di prompt punya input dengan mention yang sama.
  function checkInputs(entry, args) {
    const inputs = args.inputs || [];
    const roles = entry.inputRoles || [];
    if (!roles.length) return inputs.length ? 'inputs tidak diterima task ini' : null;
    for (const role of roles) {
      const count = inputs.filter((input) => input.role === role.role).length;
      if (count < role.min || count > role.max) return `jumlah ${role.role} ${count} di luar ${role.min}..${role.max}`;
    }
    for (const input of inputs) {
      if (!roles.some((role) => role.role === input.role)) return `role ${input.role} tidak dikenal`;
      if (input.source?.kind !== 'canvas_node' || !findNode(input.source.nodeId)) return 'source bukan canvas_node yang ada';
      if (input.mention && findNode(input.source.nodeId).shortCode !== input.mention.shortCode) return 'shortCode tidak cocok';
    }
    const tokens = [...args.prompt.matchAll(/<<@([^>]+)>>/g)].map((match) => match[1]).sort();
    const mentions = inputs.map((input) => input.mention?.shortCode).filter(Boolean).sort();
    if (JSON.stringify(tokens) !== JSON.stringify(mentions)) return 'token <<@...>> tidak cocok dengan inputs';
    return null;
  }

  function handleTool(name, args) {
    state.calls.push({ name, args });
    const canvasAnswer = handleCanvasTool(name, args);
    if (canvasAnswer) return canvasAnswer;
    switch (name) {
      case 'topview_get_credit':
        return jsonText({ code: '200', message: 'Success', result: { remainCredit: state.credit, expiredTime: null } });
      case 'topview_estimate_task_credits': {
        const video = ['image_to_video', 'text_to_video', 'omni_reference'].includes(args.req.taskType);
        if (video && state.estimateMissing) {
          return jsonText({ code: '200', message: 'Success', result: { taskType: args.req.taskType, billingMode: 'estimated', count: 1 } });
        }
        if (video) {
          // Angka V0: Seedance 2.5 sekitar 0,7 kredit/detik di 480p dan 1,5 di 720p.
          const perSecond = Number(args.req.resolution) <= 480 ? 0.7 : 1.5;
          const credits = Math.round(args.req.duration * perSecond * 100) / 100;
          return jsonText({
            code: '200',
            message: 'Success',
            result: { taskType: args.req.taskType, billingMode: 'estimated', estimatedCredits: credits, estimatedPayableCredits: credits, count: 1, ...state.estimateExtra },
          });
        }
        const credits = args.req.taskType === 'image_edit' ? 0.4 : args.req.resolution === '2K' ? 0.3 : 0.2;
        return jsonText({
          code: '200',
          message: 'Success',
          result: { taskType: args.req.taskType, billingMode: 'estimated', estimatedCredits: credits, estimatedPayableCredits: credits, count: 1, ...state.estimateExtra },
        });
      }
      case 'topview_get_generation_config': {
        if (args.req.type !== 'music') return jsonText({ code: '4000', message: 'Tiruan hanya punya konfigurasi musik', result: null });
        const result = structuredClone(state.musicConfig);
        // Seperti aslinya: batas model hanya ada di `raw`, dan `raw` hanya dikirim bila diminta.
        result.rawConfigIncluded = args.req.includeRawConfig === true;
        if (!result.rawConfigIncluded) for (const model of result.models) delete model.raw;
        return jsonText({ code: '200', message: 'Success', result });
      }
      case 'topview_list_credit_logs': {
        if (state.creditLogMode === 'error') return failure('errorCode=INTERNAL_ERROR message="Log kredit sedang tidak tersedia" retryable=true');
        const records = state.creditLogMode === 'hidden' ? [] : state.creditLogs.flatMap((row) => (state.creditLogMode === 'duplicate' ? [row, { ...row, id: `${row.id}b` }] : [row]));
        return jsonText({ code: '200', message: 'Success', result: { total: records.length, records } });
      }
      case 'create_topview_canvas_asset_node': {
        if (!SHORT_PREFIX[args.assetKind] || !args.title || args.height !== undefined) {
          return failure('errorCode=PARAMETER_VALIDATION_FAILED message="assetKind/title/height" retryable=false');
        }
        const count = state.nodes.filter((node) => node.type === 'asset').length + 1;
        const node = {
          id: `node_asset_${count}`,
          type: 'asset',
          parentId: null,
          x: args.x,
          y: args.y,
          // Tinggi dihitung server. Karakter 480 x 688 dari server hidup (KN1); jenis lain belum dicek.
          width: 480,
          height: args.assetKind === 'character' ? 688 : 380,
          assetKind: args.assetKind,
          title: args.title,
          description: args.description,
          mentionName: args.mentionName,
          consistencyStatus: state.assetProjection,
          code: `${SHORT_PREFIX[args.assetKind]}_${count}`,
        };
        node.shortCode = node.consistencyStatus === 'projected' ? node.code : undefined;
        state.nodes.push(node);
        return structured({
          status: 'created',
          nodeId: node.id,
          shortCode: node.shortCode,
          mentionToken: node.shortCode ? `@${node.shortCode}` : undefined,
          consistencyStatus: node.consistencyStatus,
          revision: state.nodes.length,
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        });
      }
      case 'update_topview_canvas_asset_node': {
        const node = findNode(args.nodeId);
        if (node?.type !== 'asset') return failure('errorCode=NOT_AN_ASSET_NODE message="Bukan kartu aset" retryable=false');
        const children = args.patch.primaryReferenceIds || [];
        if (children.some((id) => findNode(id)?.parentId !== node.id)) {
          return failure('errorCode=PARAMETER_VALIDATION_FAILED message="primaryReferenceIds harus anak kartu" retryable=false');
        }
        Object.assign(node, args.patch);
        return structured({ status: 'updated', nodeId: node.id, revision: state.nodes.length });
      }
      case 'get_topview_canvas_node_details': {
        const visible = (nodeId) => {
          const left = state.hiddenFromDetails.get(nodeId);
          if (!left) return true;
          state.hiddenFromDetails.set(nodeId, left - 1);
          return false;
        };
        return structured({
          nodeDetails: args.nodeIds.filter(findNode).filter(visible).map((nodeId) => {
            const node = findNode(nodeId);
            return {
              nodeId,
              type: node.type,
              title: node.title,
              shortCode: node.shortCode,
              consistencyStatus: node.consistencyStatus,
              // KN1: hidden (dan locked) hanya terbaca di sini, di dalam `data`.
              data: {
                hidden: Boolean(node.hidden),
                locked: Boolean(node.locked),
                ...(node.durationMs !== undefined ? { mediaRef: { storage: 's3', objectKey: `media/${nodeId}`, durationMs: node.durationMs } } : {}),
              },
            };
          }),
        });
      }
      case 'prepare_topview_canvas_media_upload': {
        const ext = /\.(png|jpe?g)$/i.exec(args.fileName || '')?.[1];
        if (!ext || !(args.fileSize > 0)) return failure('errorCode=UNSUPPORTED_MEDIA message="Hanya JPG/PNG" retryable=false');
        state.uploads += 1;
        const objectKey = `canvas/upload/${state.uploads}.${ext.toLowerCase()}`;
        return structured({
          uploadUrl: `${UPLOAD_HOST}/put?key=${encodeURIComponent(objectKey)}&X-Amz-Signature=rahasia-unggah`,
          requiredHeaders: { 'x-amz-acl': 'private' },
          objectKey,
        });
      }
      case 'create_topview_canvas_media_node': {
        if (!state.putKeys.has(args.url)) return failure('errorCode=MEDIA_NOT_FOUND message="Berkas belum diunggah" retryable=false');
        if (state.createMediaFailAfter !== null) {
          if (state.createMediaFailAfter === 0) {
            state.createMediaFailAfter = null;
            return failure('errorCode=INTERNAL message="Gagal membuat node media" retryable=true');
          }
          state.createMediaFailAfter -= 1;
        }
        // KN1: tanpa width/height server memberi 480 x 270, bukan rasio berkas.
        const number = state.nodes.length + 1;
        const node = { id: `node_media_${number}`, type: 'image', parentId: null, x: args.x, y: args.y, width: args.width ?? 480, height: args.height ?? 270, title: args.title, shortCode: state.mediaNoShortCode ? undefined : `img_${number}` };
        state.nodes.push(node);
        if (state.mediaDetailsLag) state.hiddenFromDetails.set(node.id, state.mediaDetailsLag);
        return structured({ status: 'created', nodeId: node.id, shortCode: node.shortCode, consistencyStatus: 'projected', revision: state.nodes.length });
      }
      case 'set_topview_canvas_node_parent': {
        const node = findNode(args.nodeId);
        const parent = args.parentId ? findNode(args.parentId) : null;
        if (!node || (args.parentId && parent?.type !== 'asset')) {
          return failure('errorCode=INVALID_PARENT message="parentId must reference an asset node." retryable=false');
        }
        Object.assign(node, { parentId: args.parentId, x: args.x, y: args.y });
        return structured({ status: 'updated', nodeId: node.id, revision: state.nodes.length });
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
      case 'get_topview_canvas_generation_capabilities': {
        const wanted = args.taskTypes || (args.taskType ? [args.taskType] : null);
        const capabilities = state.models.filter(
          (item) => item.mediaType === args.mediaType && (!wanted || wanted.includes(item.taskType)),
        );
        return structured({ canvasId: args.canvasId, capabilityVersion: state.capabilityVersion, capabilities });
      }
      case 'get_topview_canvas_state':
        // Kunci mengikuti server hidup (KN1): judul sebagai `label`, tanpa hidden/locked.
        return structured({
          canvasId: args.canvasId,
          revision: state.nodes.length,
          nodes: state.nodes
            .filter((node) => !args.types || args.types.includes(node.type || 'image'))
            .filter((node) => !args.nodeIds || args.nodeIds.includes(node.id))
            .map(({ id, x, y, width, height, type, parentId, title, shortCode, assetKind }, zIndex) => ({
              id,
              type: type || 'image',
              label: title ?? null,
              x,
              y,
              width,
              height,
              rotation: 0,
              parentId: parentId ?? null,
              zIndex,
              shortCode,
              ...(assetKind ? { assetKind } : {}),
            })),
        });
      case 'submit_topview_canvas_generation_task': {
        if (args.capabilityVersion !== state.capabilityVersion) {
          return failure(
            `errorCode=CAPABILITY_VERSION_EXPIRED message="Capability version expired" canvasId=${args.canvasId} retryable=true nextAction=refetch_capabilities`,
          );
        }
        const model = state.models.find(
          (item) => item.model === args.model && item.taskType === args.taskType && item.mediaType === args.mediaType,
        );
        // additionalProperties: false: hanya kunci yang diiklankan (enum atau default), nilai enum harus cocok.
        const allowed = model ? [...Object.keys(model.parameterEnums), ...Object.keys(model.defaults)] : [];
        const bad = Object.entries(args.parameters || {}).find(
          ([key, value]) => !allowed.includes(key) || (model.parameterEnums[key] && !model.parameterEnums[key].includes(value)),
        );
        if (!model || bad || !args.prompt || !args.commandId || args.expectedRevision !== undefined) {
          return failure(`errorCode=PARAMETER_VALIDATION_FAILED message="Parameter tidak valid: ${bad ? bad[0] : 'model/taskType/prompt/commandId'}" retryable=false`);
        }
        const inputProblem = checkInputs(model, args);
        if (inputProblem) return failure(`errorCode=PARAMETER_VALIDATION_FAILED message="inputs: ${inputProblem}" retryable=false`);
        // Penolakan asli akun tanpa paket (24 Nov 2026): sebelum node dibuat, kredit tidak terpotong.
        if (!state.subscribed) return failure('message="Please subscribe to generate." retryable=false');
        const known = state.commands.get(args.commandId);
        if (known) return structured({ status: 'running', ...known, commandId: args.commandId });
        const nodeId = `node_gen_${state.nodes.length + 1}`;
        const taskId = `task_${state.tasks.size + 1}`;
        const isVideo = args.mediaType === 'video';
        const shortCode = `${isVideo ? 'vid' : 'img'}_${state.nodes.length + 1}`;
        state.nodes.push({ id: nodeId, type: isVideo ? 'video' : 'image', shortCode, ...args.layout });
        state.tasks.set(taskId, {
          nodeId,
          polls: 0,
          outcome: /GAGAL/.test(args.prompt) ? 'fail' : 'success',
          video: isVideo,
          durationMs: isVideo ? (args.parameters.duration || 5) * 1000 : undefined,
        });
        state.commands.set(args.commandId, { nodeId, taskId });
        state.credit = Math.round((state.credit - (isVideo ? 2.8 : 0.2)) * 100) / 100;
        state.creditLogs.push({ id: `log_${state.creditLogs.length + 1}`, taskId, taskType: args.taskType, credit: isVideo ? -2.8 : -0.2, createTime: '2026-11-25 05:10:00' });
        return structured({ status: 'init', nodeId, taskId, commandId: args.commandId, revision: state.nodes.length, capabilityVersion: args.capabilityVersion });
      }
      case 'refresh_topview_canvas_generation_task': {
        const task = state.tasks.get(args.taskId);
        if (!task || task.nodeId !== args.nodeId) return failure('errorCode=TASK_NOT_FOUND message="Task tidak ditemukan" retryable=false');
        task.polls += 1;
        const head = `nodeId=${args.nodeId} taskId=${args.taskId} revision=${state.nodes.length}`;
        if (task.polls < state.pollsUntilDone) return plainText(`status=running ${head} updated=false`);
        if (task.outcome === 'fail') return plainText(`status=fail ${head} updated=true errorMessage="${state.failMessage}"`);
        if (task.video) {
          return structured({
            status: 'success',
            nodeId: args.nodeId,
            taskId: args.taskId,
            mediaRef: { storage: 's3', objectKey: `video/${args.taskId}/hasil.mp4`, mimeType: 'video/mp4', durationMs: task.durationMs },
          });
        }
        return plainText(`status=success ${head} updated=true mediaRef=analyzed_image/task/${args.taskId}/hasil.png`);
      }
      case 'download_topview_canvas_nodes': {
        if (state.downloadFailuresLeft > 0) {
          state.downloadFailuresLeft -= 1;
          return failure('errorCode=MEDIA_FORBIDDEN message="Tautan unduh belum siap" retryable=true');
        }
        return structured({
          downloadArtifacts: args.nodeIds.map((nodeId) => {
            const ext = findNode(nodeId)?.type === 'video' ? 'mp4' : 'png';
            return {
              nodeId,
              type: ext === 'mp4' ? 'video' : 'image',
              url: `${DOWNLOAD_HOST}/${nodeId}.${ext}?X-Amz-Signature=rahasia`,
              fileName: `${nodeId}.${ext}`,
            };
          }),
        });
      }
      default:
        return handleMusicTool(state, name, args) ?? failure(`errorCode=UNKNOWN_TOOL message="Tool ${name} tidak dikenal"`);
    }
  }

  // --- Rapikan canvas (KN3): tool pindah dan label, bentuk argumen dari skema tool plugin 1.0.6 ---
  // (test/fixtures/topview/kanvas-tool-schemas.json), ukuran bawaan dari server hidup KN1.
  const WRITE_TOOLS = new Set([
    'prepare_topview_canvas_media_upload',
    'create_topview_canvas_media_node',
    'create_topview_canvas_asset_node',
    'update_topview_canvas_asset_node',
    'set_topview_canvas_node_parent',
    'create_topview_canvas_text_node',
    'update_topview_canvas_node',
    'transform_topview_canvas_nodes',
    'move_topview_canvas_node',
    'set_topview_canvas_nodes_state',
    'delete_topview_canvas_nodes',
    'delete_topview_canvas',
  ]);

  function handleCanvasTool(name, args) {
    if (WRITE_TOOLS.has(name)) {
      state.writeCount += 1;
      if (state.failWriteAt === state.writeCount) return failure('errorCode=INTERNAL_ERROR message="Gangguan tiruan pada panggilan tulis" retryable=true');
    }
    switch (name) {
      case 'create_topview_canvas_text_node': {
        if (!args.title || !args.content || !Number.isFinite(args.x) || !Number.isFinite(args.y)) {
          return failure('errorCode=PARAMETER_VALIDATION_FAILED message="title/content/x/y" retryable=false');
        }
        const node = { id: `node_text_${state.nodes.length + 1}`, type: 'text', parentId: null, x: args.x, y: args.y, width: args.width ?? 360, height: args.height ?? 180, title: args.title, content: args.content };
        state.nodes.push(node);
        return structured({ status: 'created', nodeId: node.id, consistencyStatus: 'committed', x: node.x, y: node.y, width: node.width, height: node.height });
      }
      case 'update_topview_canvas_node': {
        const node = findNode(args.nodeId);
        if (!node || !args.patch || !Object.keys(args.patch).length) return failure('errorCode=NODE_NOT_FOUND message="Node tidak ditemukan" retryable=false');
        if (args.patch.title !== undefined) node.title = args.patch.title;
        if (args.patch.content !== undefined) node.content = args.patch.content;
        return structured({ status: 'updated', nodeId: node.id, consistencyStatus: 'committed' });
      }
      case 'transform_topview_canvas_nodes': {
        const list = args.transforms || [];
        if (!list.length || list.length > 50 || list.some((item) => !findNode(item.nodeId))) {
          return failure('errorCode=PARAMETER_VALIDATION_FAILED message="transforms 1..50 dengan nodeId yang ada" retryable=false');
        }
        for (const item of list) {
          const node = findNode(item.nodeId);
          if (item.x !== undefined) node.x = item.x;
          if (item.y !== undefined) node.y = item.y;
          if (item.width !== undefined && node.type !== 'asset') node.width = item.width;
          if (item.height !== undefined && node.type !== 'asset') node.height = item.height;
        }
        return structured({ status: 'updated', consistencyStatus: 'committed', nodes: list.map((item) => ({ nodeId: item.nodeId })) });
      }
      case 'move_topview_canvas_node': {
        const node = findNode(args.nodeId);
        if (!node) return failure('errorCode=NODE_NOT_FOUND message="Node tidak ditemukan" retryable=false');
        Object.assign(node, { x: args.x, y: args.y });
        return structured({ status: 'updated', nodeId: node.id, consistencyStatus: 'committed' });
      }
      default:
        return null;
    }
  }

  /** Menanam node yang tidak dikenal NiteMovie (buatan Ay di situs, sisa lama), lengkap dengan ukuran. */
  function plant(node) {
    const planted = { type: 'image', parentId: null, width: 480, height: 270, ...node };
    state.nodes.push(planted);
    return planted;
  }

  const origin = () => `http://127.0.0.1:${httpServer.address().port}`;
  const sendJson = (res, status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));

  const httpServer = http.createServer(async (req, res) => {
    // Penemuan OAuth (RFC 9728 dan RFC 8414) dan endpoint token untuk uji penyegaran.
    if (req.method === 'GET' && req.url.startsWith('/.well-known/oauth-protected-resource')) {
      return sendJson(res, 200, { resource: `${origin()}/mcp`, authorization_servers: [origin()], scopes_supported: ['mcp:tools'] });
    }
    if (req.method === 'GET' && req.url === '/.well-known/oauth-authorization-server') {
      return sendJson(res, 200, {
        issuer: origin(),
        authorization_endpoint: `${origin()}/authorize`,
        token_endpoint: `${origin()}/token`,
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      });
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    if (req.url === '/token') {
      const form = new URLSearchParams(raw);
      state.refreshRequests.push({ grantType: form.get('grant_type'), refreshToken: form.get('refresh_token'), clientId: form.get('client_id') });
      if (form.get('grant_type') !== 'refresh_token' || state.refreshOutcome !== 'ok') {
        return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Refresh token tidak berlaku.' });
      }
      return sendJson(res, 200, { access_token: state.nextAccessToken, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh-baru' });
    }
    state.authHeaders.push(req.headers.authorization || null);
    state.clientHeaders.push({ client: req.headers['x-topview-plugin-client'] || null, version: req.headers['x-topview-plugin-version'] || null });
    const body = JSON.parse(raw);
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');

    // Tanpa sesi: satu Server dan satu transport per permintaan.
    const server = new Server({ name: 'topview-tiruan', version: '0.0.1' }, { capabilities: { tools: {} } });
    server.setRequestHandler(CallToolRequestSchema, (request) => {
      // Gerbang Topview menolak token kedaluwarsa dengan galat JSON-RPC, bukan HTTP 401 (galat asli 25 Nov 2026).
      if (state.expiredTokens.has(token)) {
        if (request.params.name === 'topview_get_credit') throw new McpError(-32602, 'Missing required header: Topview-Uid');
        throw new McpError(-32004, 'Canvas MCP HTTP 400 : {"error":"A non-expired oauth_jwt actor with uid, teamId, and mcp:tools is required."}');
      }
      return handleTool(request.params.name, request.params.arguments || {});
    });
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
    handlePut,
    plant,
    callsTo: (name) => state.calls.filter((call) => call.name === name),
    close: () =>
      new Promise((resolve) => {
        httpServer.closeAllConnections();
        httpServer.close(resolve);
      }),
  };
}

// --- Generate lagu (MU4, docs/kontrak-musik.md 4.8) ---
// Bentuk jawaban ta_upload_*, topview_generate_music, dan topview_query_task untuk ai_music belum pernah terlihat dari
// akun asli: yang di bawah ini tebakan yang sama dengan pembacanya di server/music-topview.mjs, bukan salinan jawaban asli.
// State musik dibuat saat pertama dipakai: `state.music.outputs` = jumlah keluaran per tugas (bawaan 2).

const ok200 = (result) => jsonText({ code: '200', message: 'Success', result });
const bad = (code, message) => jsonText({ code, message, result: null });

function handleMusicTool(state, name, args) {
  state.music ??= { uploads: 0, tasks: new Map(), outputs: 2 };
  const music = state.music;
  switch (name) {
    case 'ta_upload_credential': {
      if (!['mp3', 'wav', 'm4a', 'flac', 'ogg'].includes(args.format)) return bad('4000', `format ${args.format} tidak didukung`);
      music.uploads += 1;
      const fileId = `file_audio_${music.uploads}`;
      return ok200({ fileId, uploadUrl: `${UPLOAD_HOST}/put?key=${fileId}&X-Amz-Signature=rahasia-audio` });
    }
    case 'ta_upload_check_file':
      return state.putKeys.has(args.fileId) ? ok200({ fileId: args.fileId, exist: true }) : bad('4004', 'File not uploaded');
    case 'topview_generate_music': {
      const req = args.req || {};
      const model = state.musicConfig.models.find((item) => item.submitModel === req.model);
      if (!model) return bad('4000', 'Provide a model from generation config');
      const limit = model.raw?.parameters?.maxLyricsLength;
      if (req.lyrics && limit && req.lyrics.length > limit) return bad('4000', `lyrics longer than ${limit}`);
      if (req.referenceAudio && !state.putKeys.has(req.referenceAudio.fileId)) return bad('4000', 'referenceAudio fileId not found');
      // Sama dengan penolakan gambar akun tanpa paket (24 Nov 2026): tanpa tugas, tanpa potongan kredit.
      if (!state.subscribed) return failure('message="Please subscribe to generate." retryable=false');
      if (music.reject) return bad('4002', music.reject); // penolakan bayar lain, mis. kredit atau kuota habis
      const taskId = `music_task_${music.tasks.size + 1}`;
      music.tasks.set(taskId, { polls: 0, outcome: /GAGAL/.test(req.lyrics || '') ? 'fail' : 'success', outputs: music.outputs });
      const price = Number(model.raw?.pricing?.default ?? 1);
      state.credit = Math.round((state.credit - price) * 100) / 100;
      state.creditLogs.push({ id: `log_${state.creditLogs.length + 1}`, taskId, taskType: 'ai_music', credit: -price, createTime: '2026-11-26 05:10:00' });
      return ok200({ taskId, status: 'init' });
    }
    case 'topview_query_task': {
      const task = music.tasks.get(args.req?.taskId);
      if (!task || args.req.taskType !== 'ai_music') return bad('4004', 'Task tidak ditemukan');
      task.polls += 1;
      if (task.polls < state.pollsUntilDone) return ok200({ taskId: args.req.taskId, status: 'running' });
      if (task.outcome === 'fail') return ok200({ taskId: args.req.taskId, status: 'fail', errorMessage: state.failMessage });
      return ok200({
        taskId: args.req.taskId,
        status: 'success',
        musicList: Array.from({ length: task.outputs }, (_, index) => ({
          audioUrl: `${DOWNLOAD_HOST}/${args.req.taskId}-${index + 1}.mp3?X-Amz-Signature=rahasia`,
          coverUrl: `${DOWNLOAD_HOST}/${args.req.taskId}-${index + 1}.jpg?X-Amz-Signature=rahasia`,
        })),
      });
    }
    default:
      return null;
  }
}
