// 职责：桌面端 IPC 注册。渲染进程经 contextBridge 调用的所有主进程能力入口，
// 含来源信任校验(rejectUntrustedIpc)与全部 wanjuan:* 通道。
const path = require("node:path");
const fs = require("node:fs");
const { app, ipcMain, dialog, BrowserWindow } = require("./electron-refs.cjs");
const { getDesktopBaseUrl } = require("./runtime-state.cjs");
const { appendDesktopLog, formatErrorMessage } = require("./logging.cjs");
const { sanitizeFilename } = require("./utils/paths.cjs");
const { ensureExtname, extensionFromMime } = require("./utils/mime.cjs");
const {
  defaultDownloadDirectory,
  resolveWritableDownloadDirectory,
  mediaLibraryRoot,
} = require("./utils/paths.cjs");
const { assertPublicHttpUrl } = require("./net/security.cjs");
const {
  setDesktopPerformanceSettings,
  classifyDesktopProxyFetch,
  enqueueDesktopProxyFetch,
  createDesktopAbortError,
  sanitizeProxyFetchHeaders,
  proxyHttpRequest,
  desktopProxyFetchControllers,
} = require("./net/proxy-fetch.cjs");
const { extractKnowledgeFileText } = require("./knowledge.cjs");
const { isEncryptedBackupOutput } = require("./encrypted-backup-output.cjs");
const { normalizeImagePayload, bufferFromDownloadPayload, bufferFromMediaPayload } = require("./media/payload.cjs");
const {
  persistProjectAsset,
  diagnoseProjectAssets,
  checkProjectAssets,
  findProjectAssetsInFolder,
  removeProjectAssets,
  walkAssetFolder,
  loadProjectAssetManifests,
  validateExternalProjectAssetFiles,
  resolveExternalAssetManifestFile,
  copyExternalProjectAssetFiles,
  injectExternalAssetBundleSummary,
} = require("./assets/project-assets.cjs");
const {
  beginProjectMigration,
  getProjectMigration,
  listIncompleteMigrations,
  saveProjectMigrationSnapshot,
  loadProjectMigrationSnapshot,
  cancelProjectMigration,
  commitProjectMigration,
  rollbackProjectMigration,
  syncProjectReferences,
  cleanupUnreferencedBlobs,
  isProjectMigrationLocked,
} = require("./assets/migration-manager.cjs");
const {
  rebuildReferenceIndex,
  scanReclaimable,
  moveUnreferencedToTrash,
  listTrash,
  restoreTrash,
  purgeTrash,
  getStorageOptimizationStatus,
} = require("./assets/storage-optimization.cjs");
const {
  getQwenTtsToolStatus,
  installQwenTtsTool,
  getRealEsrganToolStatus,
  installRealEsrganTool,
  getDefaceToolStatus,
  installDefaceTool,
  importExtensionToolPack,
  extensionInstallLogPath,
  cloneVoiceWithQwenTts,
  upscaleVideoWithRealEsrgan,
  setRealEsrganJobPaused,
  getRealEsrganJobStatus,
  blurVideoFaces,
  trimVideoSegment,
} = require("./tools/external-tools.cjs");
const { uploadToAnonymousHosts, validatePublicMediaUrl } = require("./uploaders/anonymous-hosts.cjs");
const { uploadToTos, uploadToQiniuS3 } = require("./uploaders/cloud-storage.cjs");
const { getDefaultArkTrustedAssetService } = require("./uploaders/ark-trusted-assets.cjs");
const { uploadToCustomPublicHost } = require("./uploaders/custom-host.cjs");
const {
  inspectTianjiGenerationRequest,
  validateTianjiGenerationRequest,
  captureTianjiGenerationPreflight,
} = require("./tianji-request-guard.cjs");

const { checkForUpdates } = require("./update-checker.cjs");
const {
  getWorkspaceTeamStatus,
  startWorkspaceTeamServer,
  stopWorkspaceTeamServer,
  updateWorkspaceTeamPublishedTemplates,
  fetchWorkspaceTeamMember,
} = require("./workspace-team.cjs");
const { defaultCloudPromptService } = require("./cloud-prompt-service.cjs");
const { createCloudProjectBridge } = require("./cloud-project-bridge.cjs");
const {
  bootstrapAccount,
  resetAccountPassword,
  confirmRelayLink,
  connectEnterpriseWorkspace,
  continueWithLocalMode,
  createEnterpriseGateway,
  disconnectEnterpriseWorkspace,
  getCurrentAccount,
  getEnterpriseManagement,
  getEnterpriseStorageOverlay,
  getRechargeStore,
  getRelayAccount,
  getRelayUsageRecords,
  getWallet,
  getWalletTransactions,
  invokeEnterpriseTeamTemplates,
  loginAccount,
  logoutAccount,
  publishEnterpriseGatewayConfig,
  proxyEnterpriseRequest,
  proxyEnterpriseUpload,
  releaseCreatedEnterpriseGateway,
  refreshEnterpriseWorkspaceConfig,
  refreshAccountSession,
  requestWithManagedRelayRetry,
  redeemWalletCode,
  regenerateRelayKey,
  revealRelayKey,
  setManagedRelayOptIn,
  resetAccountOnboarding,
  removeEnterpriseMember,
  sendAccountCode,
  sendRelayKeyCode,
  sendRelayLinkCode,
  startCreatedEnterpriseGateway,
  stopCreatedEnterpriseGateway,
  takeOverEnterpriseGateway,
  updateEnterpriseMember,
  updateEnterpriseMemberQuota,
  updateEnterpriseQuotaDefault,
  verifyLegacyRelayAccount,
  verifyLegacyRelayMfa,
} = require("./account-service.cjs");
const {
  LOCAL_DATA_REMOVAL_CONFIRMATION,
  scheduleManagedLocalDataRemoval,
} = require("./local-data-cleanup.cjs");

function getIpcSenderUrl(event) {
  return String(event?.senderFrame?.url || event?.sender?.getURL?.() || "");
}

function isTrustedIpcEvent(event) {
  const desktopBaseUrl = getDesktopBaseUrl();
  // 静态服务器就绪前默认拒绝所有 IPC（fail closed）。
  if (!desktopBaseUrl) return false;
  const senderUrl = getIpcSenderUrl(event);
  return senderUrl === desktopBaseUrl || senderUrl.startsWith(`${desktopBaseUrl}/`);
}

function rejectUntrustedIpc(event, channel) {
  if (isTrustedIpcEvent(event)) return null;
  // Untrusted URLs may contain tokens, private paths or user content in any
  // component, including the hostname. The channel is sufficient for audit.
  appendDesktopLog("untrusted-ipc-blocked", { channel });
  return { ok: false, error: "Blocked untrusted desktop IPC caller" };
}

function accountErrorResult(error) {
  return {
    ok: false,
    error: formatErrorMessage(error),
    code: String(error?.code || ""),
    status: Number(error?.status || 0),
  };
}

function registerDesktopIpc() {
  if (!ipcMain || !dialog) return;
  ipcMain.handle('wanjuan:assistant-window-control',(event,command)=>require('./assistant-window.cjs').controlAssistantWindow(event,command));
  require('./application-operation-ipc.cjs').registerApplicationOperationIpc({ipcMain,rejectUntrustedIpc,getService:()=>require('./application-operation-host.cjs').getApplicationOperationService()});
  let customConfigService;
  require('./custom-node-config-ipc.cjs').registerCustomNodeConfigIpc({ipcMain,rejectUntrustedIpc,getService:() => customConfigService ||= require('./custom-node-config-service.cjs').createSystemCustomNodeConfigService()});
  const assistant = require('./assistant-service.cjs');
  for (const [channel, operation] of [
    ['wanjuan:assistant-status', () => assistant.status()],
    ['wanjuan:assistant-account-start', () => assistant.startAccountAuth()],
    ['wanjuan:assistant-account-status', () => assistant.accountStatus()],
    ['wanjuan:assistant-account-cancel', () => assistant.cancelAccountAuth()],
    ['wanjuan:assistant-account-clear', () => assistant.clearAccount()],
    ['wanjuan:assistant-check-connection', () => assistant.checkConnection()],
    ['wanjuan:assistant-set-key', payload => assistant.setKey(payload?.key)],
    ['wanjuan:assistant-clear-key', () => assistant.clearKey()],
    ['wanjuan:assistant-send', payload => assistant.send(payload?.text, payload?.context)],
    ['wanjuan:assistant-cancel', () => assistant.cancelChat()],
    ['wanjuan:assistant-reset', () => assistant.reset()],
    ['wanjuan:assistant-analyze-config', payload => assistant.analyzeConfiguration(payload?.prompt)],
    ['wanjuan:assistant-workspace-list', () => assistant.workspaceList()],
    ['wanjuan:assistant-workspace-create-session', payload => assistant.workspaceCreateSession(payload)],
    ['wanjuan:assistant-workspace-read-session', payload => assistant.workspaceReadSession(payload?.id)],
    ['wanjuan:assistant-workspace-progress', payload => assistant.workspaceProgress(payload?.id,payload?.requestId,payload?.afterRevision)],
    ['wanjuan:assistant-workspace-patch-session', payload => assistant.workspacePatchSession(payload?.id,payload?.patch,payload?.revision)],
    ['wanjuan:assistant-workspace-change-session', payload => assistant.workspaceChangeSession(payload?.id,payload?.patch,payload?.revision)],
    ['wanjuan:assistant-workspace-select-session', payload => assistant.workspaceSelectSession(payload?.id)],
    ['wanjuan:assistant-workspace-create-role', payload => assistant.workspaceCreateRole(payload?.configuration)],
    ['wanjuan:assistant-workspace-read-role', payload => assistant.workspaceReadRole(payload?.id)],
    ['wanjuan:assistant-workspace-patch-role', payload => assistant.workspacePatchRole(payload?.id,payload?.configuration,payload?.revision)],
    ['wanjuan:assistant-workspace-add-attachment', payload => assistant.workspaceAddAttachment(payload?.id,payload?.attachment)],
    ['wanjuan:assistant-workspace-read-turn-attachments', payload => assistant.workspaceReadTurnAttachments(payload?.id,payload?.turnId)],
    ['wanjuan:assistant-workspace-preview-attachment', payload => assistant.workspacePreviewAttachment(payload?.id,payload?.assetId)],
    ['wanjuan:assistant-workspace-export-backup', payload => assistant.workspaceExportBackup(payload)],
    ['wanjuan:assistant-workspace-import-backup', payload => assistant.workspaceImportBackup(payload)],
    ['wanjuan:assistant-workspace-import-legacy-role', payload => assistant.workspaceImportLegacyRole(payload)],
    ['wanjuan:assistant-workspace-begin-custom-turn', payload => assistant.workspaceBeginCustomTurn(payload?.id,payload?.text)],
    ['wanjuan:assistant-workspace-custom-running', payload => assistant.workspaceCustomRunning(payload?.id,payload?.turnId)],
    ['wanjuan:assistant-workspace-complete-custom-turn', payload => assistant.workspaceCompleteCustomTurn(payload?.id,payload?.turnId,{text:payload?.text,code:payload?.code})],
    ['wanjuan:assistant-workspace-send', payload => assistant.workspaceSend(payload?.id,payload?.text,payload?.context,payload?.requestId)],
    ['wanjuan:assistant-workspace-cancel', payload => assistant.workspaceCancel(payload?.id)],
  ]) {
    ipcMain.handle(channel, async (event, payload = {}) => {
      const blocked = rejectUntrustedIpc(event, channel);
      if (blocked) return blocked;
      try { return {ok:true, value:await operation(payload)}; }
      catch (error) {
        // Never return exception messages: provider/runtime diagnostics may
        // include user prompts, credentials or local paths.
        const code = /^ASSISTANT_[A-Z_]+$/.test(error?.code || '') ? error.code : 'ASSISTANT_FAILED';
        return {ok:false, code};
      }
    });
  }
  // The server remains authoritative: the bridge probes the authenticated
  // endpoint before advertising cloud projects. An explicit local kill switch
  // is retained for recovery and isolated tests.
  const cloudProjects = createCloudProjectBridge({ enabled: process.env.WANJUAN_EXPERIMENTAL_CLOUD_PROJECTS !== "0" });

  const agents = require('./agent-connection.cjs');
  let checking, exporting=false;
  ipcMain.handle('wanjuan:agent-connection', async (event, action) => {
    const blocked = rejectUntrustedIpc(event, 'wanjuan:agent-connection');
    if (blocked) return blocked;
    try {
      const options = agents.localOptions(app);
      if(action==='discover'||action?.kind==='installSkill'){
        const skills=require('./agent-skill-install.cjs');
        // Profile roots and executable paths always come from this process.
        const local={...options,platform:process.platform,home:app.getPath('home'),
          appData:app.getPath('appData'),localData:process.env.LOCALAPPDATA};
        if(process.env.STARCANVAS_ISOLATED_CANDIDATE_QA==='1'||process.env.WANJUAN_TEST_USER_DATA_PATH){
          local.home=path.join(options.userData,'agent-test-home');
          local.appData=path.join(local.home,'AppData');
          local.localData=path.join(local.home,'Local');
        }
        if(action==='discover') return {ok:true,targets:skills.scan(local)};
        if(!event.sender?.mainFrame || event.senderFrame!==event.sender.mainFrame) return {ok:false,stage:'missing'};
        return await skills.install(local,action.id);
      }
      if (action==='config') return {ok:true,config:agents.connectionFor(options)};
      if (action==='check') {
        checking ??= agents.probeConnection(options).finally(()=>{checking=undefined;});
        return await checking;
      }
      if (!['doubao','workbuddy'].includes(action) || exporting) return {ok:false,stage:'export'};
      exporting=true;
      try {
        const target = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
          title:'保存本机智能体接入包', defaultPath:'StarCanvas-'+action+'.zip',
          filters:[{name:'ZIP',extensions:['zip']}]
        });
        if(target.canceled || !target.filePath) return {ok:false,canceled:true};
        if(path.extname(target.filePath).toLowerCase()!=='.zip') return {ok:false,stage:'export'};
        await fs.promises.writeFile(target.filePath,agents.agentKit(action,options),{flag:'wx',mode:0o600});
        return {ok:true};
      } catch (error) { return {ok:false,stage:error.code==='EEXIST'?'exists':'export'}; }
      finally { exporting=false; }
    } catch { return {ok:false,stage:'bridge'}; }
  });

  ipcMain.handle("wanjuan:check-for-updates", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:check-for-updates");
    if (blocked) return blocked;
    return checkForUpdates({ manual: true });
  });

  ipcMain.handle("wanjuan:get-default-download-directory", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:get-default-download-directory");
    if (blocked) return blocked;
    return {
      ok: true,
      path: defaultDownloadDirectory()
    };
  });

  ipcMain.handle("wanjuan:set-performance-settings", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:set-performance-settings");
    if (blocked) return blocked;
    const nextSettings = setDesktopPerformanceSettings({
      key: String(payload?.key || "balanced"),
      aiGenerateLimit: Math.max(1, Math.min(10, Math.round(Number(payload?.aiGenerateLimit) || 3)))
    });
    appendDesktopLog("performance-settings-updated", nextSettings);
    return { ok: true, settings: nextSettings };
  });

  ipcMain.handle("wanjuan:workspace-team-status", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:workspace-team-status");
    if (blocked) return blocked;
    return { ok: true, status: getWorkspaceTeamStatus() };
  });

  ipcMain.handle("wanjuan:workspace-team-start", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:workspace-team-start");
    if (blocked) return blocked;
    return startWorkspaceTeamServer(payload || {});
  });

  ipcMain.handle("wanjuan:workspace-team-stop", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:workspace-team-stop");
    if (blocked) return blocked;
    return stopWorkspaceTeamServer();
  });

  ipcMain.handle("wanjuan:workspace-team-update-templates", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:workspace-team-update-templates");
    if (blocked) return blocked;
    return updateWorkspaceTeamPublishedTemplates(payload?.templates || []);
  });

  ipcMain.handle("wanjuan:workspace-team-fetch-member", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:workspace-team-fetch-member");
    if (blocked) return blocked;
    return fetchWorkspaceTeamMember(payload?.address || "", payload?.timeoutMs || 8000);
  });

  ipcMain.handle("wanjuan:enterprise-team-templates", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:enterprise-team-templates");
    if (blocked) return blocked;
    try {
      return await invokeEnterpriseTeamTemplates(payload || {});
    } catch (error) {
      return {
        ok: false,
        error: formatErrorMessage(error),
        code: String(error?.code || "ENTERPRISE_TEAM_TEMPLATE_FAILED"),
        status: Number(error?.status || 0),
        details: error?.details && typeof error.details === "object" ? error.details : null,
      };
    }
  });

  ipcMain.handle("wanjuan:cloud-prompts", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:cloud-prompts");
    if (blocked) return blocked;
    return defaultCloudPromptService.invoke(payload || {});
  });

  ipcMain.handle("wanjuan:cloud-projects", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:cloud-projects");
    if (blocked) return blocked;
    try { return { ok: true, ...(await cloudProjects.invoke(payload)) }; }
    catch (error) {
      const code = /^[A-Z0-9_]{1,80}$/.test(String(error?.code || "")) ? error.code : "CLOUD_PROJECT_FAILED";
      return { ok: false, code, status: Number(error?.status || 0), error: "云项目操作未完成，请检查状态后重试" };
    }
  });

  ipcMain.handle("wanjuan:account-bootstrap", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-bootstrap");
    if (blocked) return blocked;
    return bootstrapAccount();
  });

  ipcMain.handle("wanjuan:account-enterprise-storage-overlay", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-enterprise-storage-overlay");
    if (blocked) return blocked;
    return { ok: true, ...getEnterpriseStorageOverlay() };
  });

  ipcMain.handle("wanjuan:account-send-code", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-send-code");
    if (blocked) return blocked;
    try {
      return { ok: true, ...(await sendAccountCode(payload)) };
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-login", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-login");
    if (blocked) return blocked;
    try {
      return await loginAccount(payload);
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-refresh", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-refresh");
    if (blocked) return blocked;
    try {
      return await refreshAccountSession();
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-me", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-me");
    if (blocked) return blocked;
    try {
      return await getCurrentAccount();
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  const registerAccountCommerceHandler = (channel, operation) => {
    ipcMain.handle(channel, async (event, payload = {}) => {
      const blocked = rejectUntrustedIpc(event, channel);
      if (blocked) return blocked;
      try {
        return await operation(payload || {});
      } catch (error) {
        return accountErrorResult(error);
      }
    });
  };
  registerAccountCommerceHandler("wanjuan:account-relay", () => getRelayAccount());
  registerAccountCommerceHandler("wanjuan:account-relay-opt-in", setManagedRelayOptIn);
  registerAccountCommerceHandler("wanjuan:account-password-reset", resetAccountPassword);
  registerAccountCommerceHandler("wanjuan:account-wallet", () => getWallet());
  registerAccountCommerceHandler("wanjuan:account-wallet-transactions", getWalletTransactions);
  registerAccountCommerceHandler("wanjuan:account-relay-usage", getRelayUsageRecords);
  registerAccountCommerceHandler("wanjuan:account-recharge-store", () => getRechargeStore());
  registerAccountCommerceHandler("wanjuan:account-wallet-redeem", redeemWalletCode);
  registerAccountCommerceHandler("wanjuan:account-relay-key-send-code", sendRelayKeyCode);
  registerAccountCommerceHandler("wanjuan:account-relay-key-reveal", revealRelayKey);
  registerAccountCommerceHandler("wanjuan:account-relay-key-regenerate", regenerateRelayKey);
  registerAccountCommerceHandler("wanjuan:account-relay-link-send-code", sendRelayLinkCode);
  registerAccountCommerceHandler("wanjuan:account-relay-link-verify-legacy", verifyLegacyRelayAccount);
  registerAccountCommerceHandler("wanjuan:account-relay-link-verify-mfa", verifyLegacyRelayMfa);
  registerAccountCommerceHandler("wanjuan:account-relay-link-confirm", confirmRelayLink);

  ipcMain.handle("wanjuan:account-local-mode", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-local-mode");
    if (blocked) return blocked;
    return continueWithLocalMode();
  });

  ipcMain.handle("wanjuan:account-logout", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-logout");
    if (blocked) return blocked;
    return logoutAccount();
  });

  ipcMain.handle("wanjuan:remove-local-user-data", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:remove-local-user-data");
    if (blocked) return blocked;
    if (String(payload?.confirmation || "") !== LOCAL_DATA_REMOVAL_CONFIRMATION) {
      return { ok: false, error: "确认信息不正确，未清除任何数据" };
    }
    try {
      // Revoke the current server session when possible. Cleanup still proceeds
      // offline because the local encrypted token is removed with userData.
      try {
        await Promise.race([
          logoutAccount(),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      } catch {}
      return scheduleManagedLocalDataRemoval();
    } catch (error) {
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:account-connect-enterprise", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-connect-enterprise");
    if (blocked) return blocked;
    try {
      return await connectEnterpriseWorkspace(payload);
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-create-enterprise-gateway", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-create-enterprise-gateway");
    if (blocked) return blocked;
    try {
      return await createEnterpriseGateway(payload);
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-takeover-enterprise-gateway", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-takeover-enterprise-gateway");
    if (blocked) return blocked;
    try {
      return await takeOverEnterpriseGateway(payload);
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-release-enterprise-gateway", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-release-enterprise-gateway");
    if (blocked) return blocked;
    try {
      return await releaseCreatedEnterpriseGateway(payload);
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-publish-enterprise-config", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-publish-enterprise-config");
    if (blocked) return blocked;
    try {
      return await publishEnterpriseGatewayConfig(payload);
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-refresh-enterprise-config", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-refresh-enterprise-config");
    if (blocked) return blocked;
    try {
      return await refreshEnterpriseWorkspaceConfig();
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-enterprise-management", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-enterprise-management");
    if (blocked) return blocked;
    try { return await getEnterpriseManagement(); } catch (error) { return accountErrorResult(error); }
  });

  ipcMain.handle("wanjuan:account-enterprise-member-update", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-enterprise-member-update");
    if (blocked) return blocked;
    try { return await updateEnterpriseMember(payload); } catch (error) { return accountErrorResult(error); }
  });

  ipcMain.handle("wanjuan:account-enterprise-member-remove", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-enterprise-member-remove");
    if (blocked) return blocked;
    try { return await removeEnterpriseMember(payload); } catch (error) { return accountErrorResult(error); }
  });

  ipcMain.handle("wanjuan:account-enterprise-quota-default-update", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-enterprise-quota-default-update");
    if (blocked) return blocked;
    try { return await updateEnterpriseQuotaDefault(payload); } catch (error) { return accountErrorResult(error); }
  });

  ipcMain.handle("wanjuan:account-enterprise-quota-member-update", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-enterprise-quota-member-update");
    if (blocked) return blocked;
    try { return await updateEnterpriseMemberQuota(payload); } catch (error) { return accountErrorResult(error); }
  });

  ipcMain.handle("wanjuan:enterprise-gateway-start", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:enterprise-gateway-start");
    if (blocked) return blocked;
    try {
      return await startCreatedEnterpriseGateway();
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:enterprise-gateway-stop", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:enterprise-gateway-stop");
    if (blocked) return blocked;
    try {
      return await stopCreatedEnterpriseGateway();
    } catch (error) {
      return accountErrorResult(error);
    }
  });

  ipcMain.handle("wanjuan:account-disconnect-enterprise", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-disconnect-enterprise");
    if (blocked) return blocked;
    return await disconnectEnterpriseWorkspace();
  });

  ipcMain.handle("wanjuan:account-reset-onboarding", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:account-reset-onboarding");
    if (blocked) return blocked;
    return resetAccountOnboarding();
  });

  ipcMain.handle("wanjuan:capture-window-frame", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:capture-window-frame");
    if (blocked) return blocked;
    try {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (!senderWindow || senderWindow.isDestroyed()) {
        return { ok: false, error: "Window unavailable" };
      }
      const image = await senderWindow.webContents.capturePage();
      return {
        ok: true,
        dataUrl: image.toDataURL(),
        size: image.getSize()
      };
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle("wanjuan:choose-download-directory", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:choose-download-directory");
    if (blocked) return blocked;
    const result = await dialog.showOpenDialog({
      title: String(payload?.title || "选择文件下载保存位置"),
      properties: ["openDirectory", "createDirectory"]
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { ok: false, canceled: true };
    }
    return { ok: true, path: result.filePaths[0] };
  });

  ipcMain.handle("wanjuan:choose-project-asset-file", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:choose-project-asset-file");
    if (blocked) return blocked;
    const result = await dialog.showOpenDialog({
      title: String(payload?.title || "选择要重新链接的素材文件"),
      properties: ["openFile"],
      filters: Array.isArray(payload?.filters) && payload.filters.length
        ? payload.filters
        : [{ name: "所有文件", extensions: ["*"] }]
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { ok: false, canceled: true };
    }
    return { ok: true, path: result.filePaths[0] };
  });

  ipcMain.handle("wanjuan:choose-project-asset-folder", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:choose-project-asset-folder");
    if (blocked) return blocked;
    const result = await dialog.showOpenDialog({
      title: String(payload?.title || "选择要搜索的素材文件夹"),
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { ok: false, canceled: true };
    }
    return { ok: true, path: result.filePaths[0] };
  });

  ipcMain.handle("wanjuan:choose-backup-file", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:choose-backup-file");
    if (blocked) return blocked;
    const result = await dialog.showOpenDialog({
      title: String(payload?.title || "选择StarCanvas备份 JSON"),
      properties: ["openFile"],
      filters: [
        { name: "StarCanvas备份 JSON", extensions: ["json"] },
        { name: "所有文件", extensions: ["*"] }
      ]
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { ok: false, canceled: true };
    }
    const filePath = result.filePaths[0];
    try {
      const content = fs.readFileSync(filePath, "utf8");
      let externalAssetBundle = null;
      try {
        const parsed = JSON.parse(content);
        const requestedFolderName = parsed?.modules?.projects?.externalAssetBundle?.folderName || "";
        const candidateFolders = [
          requestedFolderName ? path.join(path.dirname(filePath), sanitizeFilename(requestedFolderName)) : "",
          path.join(path.dirname(filePath), `${path.parse(filePath).name}-external-assets`)
        ].filter(Boolean);
        for (const folderPath of candidateFolders) {
          if (!fs.existsSync(folderPath)) continue;
          const files = walkAssetFolder(folderPath);
          const manifests = loadProjectAssetManifests(files);
          const manifest = manifests[0];
          if (!manifest) continue;
          externalAssetBundle = {
            folderPath,
            folderName: path.basename(folderPath),
            files: manifest.files.map((entry) => {
              const filePath = resolveExternalAssetManifestFile(folderPath, entry);
              return {
                ...entry,
                filePath: filePath && fs.existsSync(filePath) ? filePath : ""
              };
            })
          };
          break;
        }
      } catch {
        externalAssetBundle = null;
      }
      return {
        ok: true,
        path: filePath,
        name: path.basename(filePath),
        content,
        externalAssetBundle
      };
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle("wanjuan:read-knowledge-file", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:read-knowledge-file");
    if (blocked) return blocked;
    try {
      const filters = Array.isArray(payload?.filters) && payload.filters.length
        ? payload.filters
        : [
            { name: "知识文件", extensions: ["txt", "md", "markdown", "json", "csv", "js", "ts", "html", "htm", "rtf", "doc", "docx", "odt", "pdf"] },
            { name: "所有文件", extensions: ["*"] }
          ];
      const result = await dialog.showOpenDialog({
        title: String(payload?.title || "选择知识库文件"),
        properties: ["openFile"],
        filters
      });
      if (result.canceled || !result.filePaths?.[0]) {
        return { ok: false, canceled: true };
      }
      const filePath = result.filePaths[0];
      const stat = fs.statSync(filePath);
      const requestedMaxBytes = Number(payload?.maxBytes) > 0 ? Number(payload.maxBytes) : 0;
      const defaultMaxBytes = 1024 * 1024 * 50;
      const maxBytes = requestedMaxBytes || defaultMaxBytes;
      if (stat.size > maxBytes) {
        return {
          ok: false,
          error: `文件过大，当前仅支持导入 ${Math.floor(maxBytes / 1024 / 1024)}MB 以内的知识文件`
        };
      }
      const content = extractKnowledgeFileText(filePath);
      if (!content) {
        return {
          ok: false,
          error: "未能从该文件中提取到可用文本内容"
        };
      }
      return {
        ok: true,
        path: filePath,
        name: path.basename(filePath),
        size: stat.size,
        content
      };
    } catch (error) {
      return {
        ok: false,
        error: error?.message || String(error)
      };
    }
  });

  ipcMain.handle("wanjuan:save-download", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:save-download");
    if (blocked) return blocked;
    try {
      const encryptedBackup = payload?.encryptedBackup === true;
      if (encryptedBackup && (!payload?.saveAsFolder || !isEncryptedBackupOutput(payload?.text))) {
        return {ok:false, code:"BACKUP_ENCRYPTED_OUTPUT_INVALID"};
      }
      // Do not allow a second payload field (buffer, URL, etc.) to replace
      // the validated envelope or initiate an unrelated fetch.
      const { buffer, mime } = encryptedBackup ? {buffer:Buffer.from(payload.text, "utf8"), mime:"application/json"} : await bufferFromDownloadPayload({
        ...(payload || {}),
        sender: event.sender
      });
      let filename = sanitizeFilename(payload?.filename || `wanjuan-${Date.now()}`);
      const ext = extensionFromMime(mime);
      if (ext && !path.extname(filename)) filename += ext;

      let target = "";
      if (payload?.saveAsFolder) {
        const { directory: baseDirectory } = resolveWritableDownloadDirectory(payload?.directory);
        const bundleName = sanitizeFilename(payload?.folderName || filename.replace(/\.[^.]+$/i, "") || `wanjuan-backup-${Date.now()}`);
        const result = await dialog.showSaveDialog({
          title: "导出数据文件夹",
          defaultPath: path.join(baseDirectory, bundleName),
          properties: ["createDirectory"]
        });
        if (result.canceled || !result.filePath) return { ok: false, canceled: true };
        const folderPath = result.filePath;
        if (encryptedBackup) {
          // Exclusive new folder avoids overwriting a previous backup and
          // makes the deterministic external-assets folder discoverable before
          // the encrypted JSON can be opened.
          try { fs.mkdirSync(folderPath, {mode:0o700}); }
          catch (error) { if (error?.code === "EEXIST") return {ok:false, code:"BACKUP_FOLDER_EXISTS"}; throw error; }
        } else fs.mkdirSync(folderPath, { recursive: true });
        target = path.join(folderPath, filename);
      } else if (payload?.saveAs) {
        const { directory: baseDirectory } = resolveWritableDownloadDirectory(payload?.directory);
        const result = await dialog.showSaveDialog({
          title: "导出数据",
          defaultPath: path.join(baseDirectory, filename),
          filters: [
            { name: "JSON 文件", extensions: ["json"] },
            { name: "所有文件", extensions: ["*"] }
          ]
        });
        if (result.canceled || !result.filePath) return { ok: false, canceled: true };
        target = result.filePath;
      } else {
        const { directory } = resolveWritableDownloadDirectory(payload?.directory);
        target = path.join(directory, filename);
        const parsed = path.parse(target);
        let index = 1;
        while (fs.existsSync(target)) {
          target = path.join(parsed.dir, `${parsed.name}-${index}${parsed.ext}`);
          index += 1;
        }
      }

      fs.mkdirSync(path.dirname(target), { recursive: true });
      const externalAssetFiles = Array.isArray(payload?.externalAssetFiles)
        ? payload.externalAssetFiles.filter(Boolean)
        : [];
      if (encryptedBackup && externalAssetFiles.length && sanitizeFilename(payload?.externalAssetFolderName || "") !== `${path.parse(filename).name}-external-assets`) {
        return {ok:false, code:"BACKUP_ASSET_FOLDER_INVALID"};
      }
      const validation = validateExternalProjectAssetFiles(externalAssetFiles);
      if (!validation.ok) {
        return {
          ok: false,
          error: `导出已中止：${validation.missingAssets.length} 个素材源文件缺失`,
          missingAssets: validation.missingAssets,
          externalAssetValidation: validation
        };
      }
      const assetBundle = copyExternalProjectAssetFiles(
        target,
        externalAssetFiles,
        payload?.externalAssetFolderName
      );
      if (encryptedBackup && assetBundle && assetBundle.folderName !== `${path.parse(filename).name}-external-assets`) {
        // Never write an envelope whose assets would be silently undiscoverable
        // by the import chooser. The newly created media may remain on disk.
        return {ok:false, code:"BACKUP_ASSET_FOLDER_CONFLICT"};
      }
      if (assetBundle?.failed) {
        return {
          ok: false,
          error: `导出已中止：${assetBundle.failed} 个素材未能打包`,
          missingAssets: (assetBundle.manifest?.files || []).filter((entry) => entry.error),
          externalAssetBundle: assetBundle
        };
      }
      const finalText = encryptedBackup ? null : injectExternalAssetBundleSummary(payload?.text, assetBundle);
      try {
        fs.writeFileSync(target, finalText !== null ? Buffer.from(finalText, "utf8") : buffer, encryptedBackup ? {flag:"wx",mode:0o600} : undefined);
      } catch (error) {
        if (assetBundle?.createdByOperation && assetBundle.folderPath) {
          try {
            fs.rmSync(assetBundle.folderPath, { recursive: true, force: true });
          } catch {}
        }
        throw error;
      }
      return { ok: true, path: target, externalAssetBundle: assetBundle };
    } catch (error) {
      console.error("save-download failed");
      return { ok: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle("wanjuan:upload-public-media", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:upload-public-media");
    if (blocked) return blocked;
    try {
      const enterpriseResult = await proxyEnterpriseUpload("public", payload || {});
      if (enterpriseResult.handled) return enterpriseResult.response;
      const { buffer, mime, filename: rawFilename } = await bufferFromMediaPayload(payload || {});
      let filename = sanitizeFilename(payload?.filename || rawFilename || `seedance-reference-${Date.now()}${extensionFromMime(mime) || ".mp4"}`);
      const ext = extensionFromMime(mime);
      if (ext && !path.extname(filename)) filename += ext;
      const url = await uploadToAnonymousHosts(buffer, mime, filename);
      return { ok: true, url };
    } catch (error) {
      console.error("upload-public-media failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:upload-tos-media", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:upload-tos-media");
    if (blocked) return blocked;
    try {
      const enterpriseResult = await proxyEnterpriseUpload("tos", payload || {});
      if (enterpriseResult.handled) return enterpriseResult.response;
      return await uploadToTos(payload || {});
    } catch (error) {
      console.error("upload-tos-media failed", error);
      return { ok: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle("wanjuan:ark-trusted-asset-register", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:ark-trusted-asset-register");
    if (blocked) return blocked;
    try {
      return await getDefaultArkTrustedAssetService().register(payload || {});
    } catch (error) {
      console.error("ark-trusted-asset-register failed", formatErrorMessage(error));
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:ark-trusted-asset-ensure-group", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:ark-trusted-asset-ensure-group");
    if (blocked) return blocked;
    try {
      return await getDefaultArkTrustedAssetService().ensureGroup(payload || {});
    } catch (error) {
      console.error("ark-trusted-asset-ensure-group failed", formatErrorMessage(error));
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:ark-trusted-asset-cancel", async (event, requestId) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:ark-trusted-asset-cancel");
    if (blocked) return blocked;
    return getDefaultArkTrustedAssetService().cancel(requestId);
  });

  ipcMain.handle("wanjuan:ark-trusted-asset-clear-cache", async (event) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:ark-trusted-asset-clear-cache");
    if (blocked) return blocked;
    return getDefaultArkTrustedAssetService().clearCache();
  });

  ipcMain.handle("wanjuan:upload-qiniu-media", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:upload-qiniu-media");
    if (blocked) return blocked;
    try {
      const enterpriseResult = await proxyEnterpriseUpload("qiniu", payload || {});
      if (enterpriseResult.handled) return enterpriseResult.response;
      return await uploadToQiniuS3(payload || {});
    } catch (error) {
      console.error("upload-qiniu-media failed", error);
      return { ok: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle("wanjuan:upload-custom-public-media", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:upload-custom-public-media");
    if (blocked) return blocked;
    try {
      const enterpriseResult = await proxyEnterpriseUpload("custom", payload || {});
      if (enterpriseResult.handled) return enterpriseResult.response;
      return await uploadToCustomPublicHost(payload || {});
    } catch (error) {
      console.error("upload-custom-public-media failed", error);
      appendDesktopLog("upload-custom-public-media-failed", {
        error: formatErrorMessage(error),
        kind: payload?.kind || "",
        endpoint: payload?.customUpload?.endpoint || ""
      });
      if (error?.enterpriseManaged) return { ok: false, error: formatErrorMessage(error), code: String(error?.code || "ENTERPRISE_UPLOAD_FAILED") };
      try {
        const { buffer, mime, filename: rawFilename } = await bufferFromMediaPayload(payload || {});
        let filename = sanitizeFilename(payload?.filename || rawFilename || `seedance-reference-${Date.now()}${extensionFromMime(mime) || ".mp4"}`);
        const ext = extensionFromMime(mime);
        if (ext && !path.extname(filename)) filename += ext;
        const endpoint = String(payload?.customUpload?.endpoint || "").toLowerCase();
        const skipHosts = [];
        endpoint.includes("litterbox.catbox.moe") && skipHosts.push("litterbox");
        endpoint.includes("catbox.moe") && skipHosts.push("catbox");
        endpoint.includes("tmpfiles.org") && skipHosts.push("tmpfiles");
        endpoint.includes("0x0.st") && skipHosts.push("0x0");
        endpoint.includes("transfer.sh") && skipHosts.push("transfer.sh");
        endpoint.includes("uguu.se") && skipHosts.push("uguu");
        endpoint.includes("filebin.net") && skipHosts.push("filebin");
        const url = await uploadToAnonymousHosts(buffer, mime, filename, skipHosts);
        appendDesktopLog("upload-custom-public-media-fallback-succeeded", {
          kind: payload?.kind || "",
          endpoint: payload?.customUpload?.endpoint || "",
          url
        });
        return { ok: true, url, fallback: "public" };
      } catch (fallbackError) {
        console.error("upload-custom-public-media fallback failed", fallbackError);
        appendDesktopLog("upload-custom-public-media-fallback-failed", {
          error: formatErrorMessage(fallbackError),
          kind: payload?.kind || "",
          endpoint: payload?.customUpload?.endpoint || ""
        });
        return { ok: false, error: formatErrorMessage(error) };
      }
    }
  });

  ipcMain.handle("wanjuan:blur-video-faces", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:blur-video-faces");
    if (blocked) return blocked;
    try {
      return await blurVideoFaces(payload || {});
    } catch (error) {
      console.error("blur-video-faces failed", {
        name: String(error?.name || "Error"),
        code: /^[A-Z0-9_-]{1,32}$/i.test(String(error?.code || "")) ? String(error.code) : "RUNTIME_FAILED"
      });
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:trim-video-segment", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:trim-video-segment");
    if (blocked) return blocked;
    try {
      return await trimVideoSegment(payload || {});
    } catch (error) {
      console.error("trim-video-segment failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:qwen-tts-clone-voice", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:qwen-tts-clone-voice");
    if (blocked) return blocked;
    try {
      return await cloneVoiceWithQwenTts(payload || {});
    } catch (error) {
      console.error("qwen-tts-clone-voice failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:real-esrgan-upscale-video", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:real-esrgan-upscale-video");
    if (blocked) return blocked;
    try {
      return await upscaleVideoWithRealEsrgan(payload || {}, { sender: event.sender });
    } catch (error) {
      console.error("real-esrgan-upscale-video failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:real-esrgan-set-paused", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:real-esrgan-set-paused");
    if (blocked) return blocked;
    return setRealEsrganJobPaused(payload?.jobId, payload?.paused);
  });

  ipcMain.handle("wanjuan:real-esrgan-job-status", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:real-esrgan-job-status");
    if (blocked) return blocked;
    return getRealEsrganJobStatus(payload || {});
  });

  ipcMain.handle("wanjuan:get-extension-tool-status", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:get-extension-tool-status");
    if (blocked) return blocked;
    try {
      const tool = String(payload?.tool || "");
      if (tool === "deface") return getDefaceToolStatus();
      if (tool === "qwen-tts") return getQwenTtsToolStatus();
      if (tool === "real-esrgan") return getRealEsrganToolStatus();
      return { ok: false, error: "暂不支持该拓展工具" };
    } catch (error) {
      console.error("get-extension-tool-status failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:install-extension-tool", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:install-extension-tool");
    if (blocked) return blocked;
    try {
      const tool = String(payload?.tool || "");
      if (tool === "deface") return await installDefaceTool();
      if (tool === "qwen-tts") return await installQwenTtsTool();
      if (tool === "real-esrgan") return await installRealEsrganTool();
      return { ok: false, error: "暂不支持该拓展工具" };
    } catch (error) {
      console.error("install-extension-tool failed", error);
      return { ok: false, installed: false, error: formatErrorMessage(error), logPath: extensionInstallLogPath() };
    }
  });

  ipcMain.handle("wanjuan:import-extension-tool-pack", async (event, payload = {}) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:import-extension-tool-pack");
    if (blocked) return blocked;
    try {
      // 安全：忽略渲染进程传入的任意路径（payload.path），一律由用户在系统对话框中选择。
      const win = BrowserWindow.fromWebContents(event.sender);
      const result = await dialog.showOpenDialog(win || undefined, {
        title: "选择StarCanvas离线工具包",
        buttonLabel: "导入工具包",
        properties: ["openFile", "openDirectory"],
        filters: [
          { name: "StarCanvas离线工具包", extensions: ["zip"] },
          { name: "所有文件", extensions: ["*"] }
        ]
      });
      if (result.canceled || !result.filePaths?.[0]) return { ok: false, canceled: true };
      const sourcePath = result.filePaths[0];
      return await importExtensionToolPack(sourcePath);
    } catch (error) {
      console.error("import-extension-tool-pack failed", error);
      return { ok: false, error: formatErrorMessage(error), logPath: extensionInstallLogPath() };
    }
  });

  ipcMain.handle("wanjuan:persist-project-asset", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:persist-project-asset");
    if (blocked) return blocked;
    try {
      return await persistProjectAsset(payload || {});
    } catch (error) {
      console.error("persist-project-asset failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:begin-project-migration", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:begin-project-migration");
    return blocked || beginProjectMigration(payload || {});
  });
  ipcMain.handle("wanjuan:get-project-migration", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:get-project-migration");
    return blocked || getProjectMigration(payload || {});
  });
  ipcMain.handle("wanjuan:list-incomplete-migrations", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:list-incomplete-migrations");
    return blocked || listIncompleteMigrations(payload || {});
  });
  ipcMain.handle("wanjuan:save-project-migration-snapshot", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:save-project-migration-snapshot");
    return blocked || saveProjectMigrationSnapshot(payload || {});
  });
  ipcMain.handle("wanjuan:load-project-migration-snapshot", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:load-project-migration-snapshot");
    return blocked || loadProjectMigrationSnapshot(payload || {});
  });
  ipcMain.handle("wanjuan:cancel-project-migration", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:cancel-project-migration");
    return blocked || cancelProjectMigration(payload || {});
  });
  ipcMain.handle("wanjuan:commit-project-migration", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:commit-project-migration");
    return blocked || commitProjectMigration(payload || {});
  });
  ipcMain.handle("wanjuan:rollback-project-migration", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:rollback-project-migration");
    return blocked || rollbackProjectMigration(payload || {});
  });
  ipcMain.handle("wanjuan:cleanup-unreferenced-blobs", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:cleanup-unreferenced-blobs");
    return blocked || cleanupUnreferencedBlobs(payload || {});
  });
  ipcMain.handle("wanjuan:sync-project-references", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:sync-project-references");
    return blocked || syncProjectReferences(payload || {});
  });
  ipcMain.handle("wanjuan:is-project-migration-locked", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:is-project-migration-locked");
    return blocked || { ok: true, locked: isProjectMigrationLocked(payload || {}) };
  });
  ipcMain.handle("wanjuan:storage-optimization-status", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:storage-optimization-status");
    return blocked || getStorageOptimizationStatus(payload || {});
  });
  ipcMain.handle("wanjuan:rebuild-storage-reference-index", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:rebuild-storage-reference-index");
    return blocked || rebuildReferenceIndex(payload || {});
  });
  ipcMain.handle("wanjuan:scan-storage-reclaimable", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:scan-storage-reclaimable");
    return blocked || scanReclaimable(payload || {});
  });
  ipcMain.handle("wanjuan:move-unreferenced-media-to-trash", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:move-unreferenced-media-to-trash");
    return blocked || moveUnreferencedToTrash(payload || {});
  });
  ipcMain.handle("wanjuan:list-storage-trash", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:list-storage-trash");
    return blocked || listTrash(payload || {});
  });
  ipcMain.handle("wanjuan:restore-storage-trash", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:restore-storage-trash");
    return blocked || restoreTrash(payload || {});
  });
  ipcMain.handle("wanjuan:purge-storage-trash", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:purge-storage-trash");
    return blocked || purgeTrash(payload || {});
  });

  ipcMain.handle("wanjuan:check-project-assets", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:check-project-assets");
    if (blocked) return blocked;
    try {
      return await checkProjectAssets(payload || {});
    } catch (error) {
      console.error("check-project-assets failed", error);
      return { ok: false, error: formatErrorMessage(error), assets: [] };
    }
  });

  ipcMain.handle("wanjuan:diagnose-project-assets", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:diagnose-project-assets");
    if (blocked) return blocked;
    try {
      return diagnoseProjectAssets(payload || {});
    } catch (error) {
      console.error("diagnose-project-assets failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:find-project-assets-in-folder", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:find-project-assets-in-folder");
    if (blocked) return blocked;
    try {
      return await findProjectAssetsInFolder(payload || {});
    } catch (error) {
      console.error("find-project-assets-in-folder failed", error);
      return { ok: false, error: formatErrorMessage(error), matches: [] };
    }
  });

  ipcMain.handle("wanjuan:remove-project-assets", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:remove-project-assets");
    if (blocked) return blocked;
    try {
      return await removeProjectAssets(payload || {});
    } catch (error) {
      console.error("remove-project-assets failed", error);
      return { ok: false, error: formatErrorMessage(error) };
    }
  });

  ipcMain.handle("wanjuan:proxy-fetch", async (event, payload) => {
    const blocked = rejectUntrustedIpc(event, "wanjuan:proxy-fetch");
    if (blocked) return blocked;
    const requestId = String(payload?.requestId || "").trim();
    const url = String(payload?.url || "").trim();
    if (!requestId||desktopProxyFetchControllers.has(requestId)) {
      return { ok: false, error: "Invalid proxy fetch payload" };
    }
    const controller = new AbortController();
    const strictRelay=payload?.strictRelay===true;
    const streaming=payload?.streamResponse===true;let streamChunks=0,streamed=false;
    const streamFrame=part=>{if(controller.signal.aborted||rejectUntrustedIpc(event,'wanjuan:proxy-fetch')){controller.abort();throw Error('Streaming receiver unavailable');}event.senderFrame.send('wanjuan:proxy-fetch-stream',{requestId,...part});};
    desktopProxyFetchControllers.set(requestId, { controller, cancel: null,...(streaming?{frame:event.senderFrame}:{}) });
    try {
      const method = String(payload?.method || "GET").toUpperCase();
      const originalHeaders = sanitizeProxyFetchHeaders(payload?.headers);
      let headers = originalHeaders;
      const body = payload?.bodyBase64 ? Buffer.from(String(payload.bodyBase64), "base64") : undefined;
      const tianjiGenerationProfile = inspectTianjiGenerationRequest(payload, body);
      if (tianjiGenerationProfile) appendDesktopLog("tianji-generation-request-profile", tianjiGenerationProfile);
      validateTianjiGenerationRequest(tianjiGenerationProfile);
      const preflight = captureTianjiGenerationPreflight(tianjiGenerationProfile);
      if (preflight) return preflight;
      const performProxyRequest = async () => {
        const enterpriseResult = await proxyEnterpriseRequest({
          ...payload,
          url,
          method,
          headers,
        }, { signal: controller.signal });
        if (enterpriseResult.handled) return enterpriseResult.response;
        assertPublicHttpUrl(url, "Proxy URL");
        return proxyHttpRequest(url, {
          method,
          headers,
          body,
          signal: controller.signal,
          ...(strictRelay?{strictRelay:true,maxResponseBytes:method==='GET'?4*1024*1024:32*1024*1024}:{}),
          // Preserve managed-key preparation and its existing single 401
          // refresh. Never publish the rejected attempt; once text/headers are
          // published a transport error cannot be retried or switched.
          ...(streaming?{onResponse:meta=>{if(meta.status===401)return;streamed=true;streamFrame({type:'headers',...meta});},onChunk:bytes=>{if(streamed)streamFrame({type:'chunk',sequence:++streamChunks,base64:bytes.toString('base64')});}}:{}),
          requestTimeout: Number(payload?.requestTimeout || 180000)
        });
      };
      const runProxyRequest = async () => {
        return requestWithManagedRelayRetry(url, originalHeaders, async (nextHeaders) => {
          headers = nextHeaders;
          return performProxyRequest();
        });
      };
      const rule = classifyDesktopProxyFetch(payload);
      const response = rule
        ? await enqueueDesktopProxyFetch(rule, requestId, controller.signal, runProxyRequest)
        : await runProxyRequest();
      return {
        ok: true,
        status: response.status,
        statusText: response.statusText,
        headers: Array.isArray(response.headers) ? response.headers : [],
        ...(streaming?{streamed,streamChunks}:{}),
        bodyBase64: String(response.bodyBase64 || "")
      };
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") {
        return { ok: false, aborted: true, error: "The operation was aborted." };
      }
      if(strictRelay)return {ok:false,error:"Relay request failed"};
      appendDesktopLog("proxy-fetch-failed", {
        requestId,
        url,
        method: payload?.method,
        error
      });
      return { ok: false, error: formatErrorMessage(error) };
    } finally {
      desktopProxyFetchControllers.delete(requestId);
    }
  });

  ipcMain.on("wanjuan:abort-fetch", (event, requestId) => {
    if (rejectUntrustedIpc(event, "wanjuan:abort-fetch")) return;
    const normalizedId = String(requestId || "").trim();
    if (!normalizedId) return;
    const entry = desktopProxyFetchControllers.get(normalizedId);
    if (!entry) return;
    if(entry.frame&&entry.frame!==event.senderFrame)return;
    entry.controller.abort();
    if (typeof entry.cancel === "function") entry.cancel();
  });
}


module.exports = { registerDesktopIpc };
