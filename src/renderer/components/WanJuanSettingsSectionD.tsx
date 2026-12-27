// @ts-nocheck
/** WanJuanSettingsSectionD：自 WanJuanAppRoot render 抽出的 JSX 段，props 传入，行为不变。 */
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import { splitVideoModels } from "../lib/video-model-routing";
import { requestAssistantNodeFailure } from "../lib/assistant-task-inspection";
import { WanJuanGlobalTasksPanel } from "../components/global-tasks-panel";
import { WanJuanProjectGroupPanel } from "../components/project-group-panel";
import { WanJuanProjectMenu } from "../components/project-menu";
import { WanJuanRenameProjectDialog } from "../components/rename-project-dialog";

export function WanJuanSettingsSectionD(props: any) {
  const {
    ConfirmRenameProject,
    canManualRecoverImageTask,
    canManuallyRefreshGlobalTask,
    confirmProjectGroupRename,
    createProjectGroup,
    deleteProjectGroup,
    editingProjectGroupId,
    editingProjectGroupName,
    groupedProjectSections,
    handleCreateProject,
    handleManualRecoverImageTask,
    moveProjectToGroup,
    newProjectGroupId,
    newProjectName,
    persistProjectGroups,
    projectGroupDraft,
    projectGroupList,
    projectGroupSearch,
    refreshGlobalTask,
    renameProjectGroup,
    renameProjectName,
    setEditingProjectGroupId,
    setEditingProjectGroupName,
    setNewProjectName,
    setProjectGroupDraft,
    setProjectGroupSearch,
    setRenameProjectId,
    setRenameProjectName,
    ungroupedProjectList,
    $e,
    Trash2,
    VtRenameProject,
    WanJuanCanvasShell,
    assistantCanvasControllerRef,
    modelConfigurationReady = true,
    modelConfigurationUnavailable = false,
    activeProjectId,
    activeView,
    addCustomNodeTemplate,
    addTransitResource,
    apiConfigs,
    arkTrustedAssetConfig,
    audioApiKey,
    audioApiUrl,
    audioModelApiBindings,
    audioModelProtocolBindings,
    audioModels,
    customPublicUploadConfig,
    deleteCustomNodeTemplate,
    edges,
    getUnreadSystemNotifications,
    globalTasks,
    handleDeleteProject,
    imageApiKey,
    imageApiUrl,
    imageCompatResolutions,
    imageModelApiBindings,
    imageModelProtocolBindings,
    imageModels,
    isOpen,
    layeredRunConcurrencyOptions,
    layeredRunMaxConcurrency,
    maxPollingDuration,
    modelProtocolRegistry,
    newProjectIds,
    openSystemNotificationPanel,
    pollingInterval,
    presetPrompts,
    projectGroupIds,
    projectGroupPanelOpen,
    projectGroupedSectionsAll,
    projectMenuOpen,
    projectStorageLabel,
    projectUngroupedAll,
    projects,
    qiniuConfig,
    renameProjectId,
    setAssistantLauncherHost,
    runStorageMigrationForProject,
    seedanceDurations,
    seedanceEnableWebSearch,
    seedanceGenerateAudio,
    seedanceModel,
    seedanceRatios,
    seedanceResolutions,
    seedanceUploadMode,
    seedanceVirtualPortraits,
    seedanceWatermark,
    sendToPlugin,
    setArkTrustedAssetConfig,
    setActiveProjectId,
    setIsOpen,
    setNewProjectGroupId,
    setNewProjectIds,
    setProjectGroupPanelOpen,
    setProjectMenuOpen,
    settingsNotificationChecking,
    showToast2,
    textApiKey,
    textApiUrl,
    textModelApiBindings,
    textModelProtocolBindings,
    textModels,
    tianjiSeedanceModel,
    tongyiWanxiangDurations,
    tongyiWanxiangEditModels,
    tongyiWanxiangImageModels,
    tongyiWanxiangRatios,
    tongyiWanxiangReferenceImageModels,
    tongyiWanxiangResolutions,
    tongyiWanxiangTextModels,
    tosConfig,
    transitResources,
    ttsMusicModel,
    updateGlobalTasks,
    videoApiKey,
    videoApiUrl,
    videoAspectRatios,
    videoDurations,
    videoModelApiBindings,
    videoModelProtocolBindings,
    videoModelRequestProfilesText,
    videoModels,
    videoResolutions,
  } = props;

  return jsxs(`div`, {
              "data-wanjuan-assistant-view": `canvas`,
              className: `absolute inset-0 w-full h-full bg-[#121212] flex flex-col ${activeView === `canvas` ? `visible z-10` : `invisible -z-10`}`,
              children: [
                jsxs(`div`, {
                  className: `wanjuan-canvas-project-toolbar bg-[#1c1c1c] border-b border-[#333] px-4 py-2 flex items-center justify-between z-20 relative`,
                  children: [
                    jsxs(`div`, {
                      className: `wanjuan-project-actions flex items-center gap-2`,
                      children: [
                        jsx(`button`, {
                          type: `button`,
                          "data-wanjuan-project-control": `rename`,
                          onClick: () => VtRenameProject(activeProjectId),
                          className: `bg-[#2a2a2a] text-gray-100 text-xs rounded px-3 py-1 border border-[#444] hover:border-blue-500 hover:text-blue-300 w-40 truncate text-left`,
                          title: `点击重命名项目`,
                          children: projects.find((project) => project.id === activeProjectId)?.name ||
                            `未命名项目`,
                        }),
                        jsx(`select`, {
                          "data-wanjuan-project-control": `switcher`,
                          value: activeProjectId,
                          onChange: (event) => setActiveProjectId(event.target.value),
                          className: `bg-[#2a2a2a] text-gray-200 text-xs rounded px-3 py-1 border border-[#333] outline-none w-40`,
                          title: `切换项目`,
                          children: [
                            projectUngroupedAll.length > 0 &&
                            jsx(`optgroup`, {
                              label: `未分组`,
                              children: projectUngroupedAll.map((option) =>
                                jsx(
                                  `option`, {
                                    value: option.id,
                                    children: option.name
                                  },
                                  option.id,
                                ),
                              ),
                            }, `ungrouped`),
                            ...projectGroupedSectionsAll
                            .filter((group) => group.projects.length > 0)
                            .map((group) =>
                              jsx(`optgroup`, {
                                label: `${group.name} (${group.projects.length})`,
                                children: group.projects.map((project) =>
                                  jsx(
                                    `option`, {
                                      value: project.id,
                                      children: project.name
                                    },
                                    project.id,
                                  ),
                                ),
                              }, group.id),
                            ),
                          ],
                        }),
                        jsx(`button`, {
                          onClick: () => setProjectGroupPanelOpen(true),
                          className: `bg-[#2a2a2a] text-gray-300 text-xs rounded px-2 py-1 border border-[#333] hover:border-blue-500 hover:text-blue-300`,
                          title: `项目分组管理`,
                          children: `分组`,
                        }),
                        jsx(`button`, {
                          onClick: () => runStorageMigrationForProject(activeProjectId, false),
                          className: `bg-[#2a2a2a] text-gray-300 text-[10px] rounded px-2 py-1 border border-[#333] hover:border-blue-500 hover:text-blue-300`,
                          title: projects.find((project) => project.id === activeProjectId)?.storageDetail || `优先优化此项目`,
                          children: projectStorageLabel(projects.find((project) => project.id === activeProjectId)),
                        }),
                        jsx(`button`, {
                          "data-wanjuan-project-control": `create`,
                          onClick: () => {
                            let activeProject = projects.find((project) => project.id === activeProjectId),
                              currentProjectGroupId = activeProject?.groupId || ``;
                            setNewProjectGroupId(projectGroupIds.has(currentProjectGroupId) ? currentProjectGroupId : ``);
                            setProjectMenuOpen(true);
                          },
                          className: `text-gray-400 hover:text-white p-1`,
                          title: `新建项目`,
                          children: `+`,
                        }),
                        projects.length > 1 &&
                        jsx(`button`, {
                          "data-wanjuan-project-control": `delete`,
                          onClick: () => handleDeleteProject(activeProjectId),
                          className: `wanjuan-canvas-model-toolbar-icon is-delete text-red-400 hover:text-red-300 p-1`,
                          title: `删除当前项目`,
                          children: jsx(Trash2, {
                            size: 16
                          }),
                        }),
                      ],
                    }),
	                    jsx(`div`, {
	                      className: `flex items-center gap-2`,
	                      children: [
                        jsx(`div`, { ref: setAssistantLauncherHost, className: `wj-assistant-launch-slot` }),
	                        jsxs(`button`, {
	                          type: `button`,
	                          className: `wanjuan-topbar-notification-button`,
	                          title: `系统通知与公告`,
	                          "aria-label": `系统通知与公告`,
	                          disabled: settingsNotificationChecking,
	                          onClick: async (event) => {
	                            event.preventDefault();
	                            event.stopPropagation();
	                            if (settingsNotificationChecking) return;
	                            await openSystemNotificationPanel();
	                          },
	                          children: [
	                            jsxs(`svg`, {
	                              xmlns: `http://www.w3.org/2000/svg`,
	                              viewBox: `0 0 24 24`,
	                              fill: `none`,
	                              stroke: `currentColor`,
	                              strokeWidth: `2`,
	                              strokeLinecap: `round`,
	                              strokeLinejoin: `round`,
	                              "aria-hidden": `true`,
	                              children: [
	                                jsx(`path`, {
	                                  d: `M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8`,
	                                }),
	                                jsx(`path`, {
	                                  d: `M13.73 21a2 2 0 0 1-3.46 0`,
	                                }),
	                              ],
	                            }),
	                            getUnreadSystemNotifications().length > 0 &&
	                            jsx(`span`, {
	                              className: `wanjuan-topbar-notification-dot`,
	                              "aria-hidden": `true`,
	                            }),
	                          ],
	                        }),
                        jsxs(`button`, {
                          onClick: () => setIsOpen(!isOpen),
                          "aria-expanded": isOpen,
                          className: `wanjuan-task-toggle bg-transparent text-white border border-white pl-3 pr-8 py-1 rounded text-xs hover:bg-white/10 transition-colors flex items-center gap-1 relative`,
                          style: {
                            height: `30px`,
                            minWidth: `92px`,
                          },
                          children: [
                            jsx(`span`, {
                              className: `font-bold`,
                              children: wanjuanT(`任务清单`),
                            }),
                            globalTasks.filter(
                              (task) =>
                              task.status === `running` ||
                              task.status === `pending`,
                            ).length > 0 &&
                            jsx(`span`, {
                              className: `absolute rounded-full bg-red-500 animate-pulse`,
                              style: {
                                right: `14px`,
                                top: `50%`,
                                width: `8px`,
                                height: `8px`,
                                transform: `translateY(-50%)`,
                              },
                            }),
                          ],
                        }),
                      ],
                    }),
                    isOpen &&
	                    jsx(WanJuanGlobalTasksPanel, {
  canManualRecoverImageTask,
  canManuallyRefreshGlobalTask,
  globalTasks,
  handleManualRecoverImageTask,
  onInspectTask: (taskId, nodeId) => {
    if (requestAssistantNodeFailure({ source:`task`, taskId, nodeId:typeof nodeId===`string`?nodeId:``, isCurrent:()=>true })) setIsOpen(false);
  },
  refreshGlobalTask,
  setIsOpen,
  updateGlobalTasks,
}),
                  ],
                }),
                jsx(`div`, {
                  className: `flex-1 relative`,
                  // Do not mount editable model nodes against boot defaults.
                  // Their normal parameter effects are writers, not a read-only
                  // loading skeleton, and can overwrite a restored manual choice.
                  children: modelConfigurationReady ? jsx(
                    WanJuanCanvasShell, {
                      assistantCanvasControllerRef,
                      appLanguage: (globalThis as any).wanjuanI18nRuntime?.getLanguage?.() || `zh-CN`,
                      projectId: activeProjectId,
                      canvasVisible: activeView === `canvas`,
                      textApiUrl: textApiUrl,
                      textApiKey: textApiKey,
                      imageApiUrl: imageApiUrl,
                      imageApiKey: imageApiKey,
                      videoApiUrl: videoApiUrl,
                      videoApiKey: videoApiKey,
	                      audioApiUrl: audioApiUrl,
	                      audioApiKey: audioApiKey,
	                      textModel: textModels,
	                      drawingModel: imageModels,
	                      imageCompatResolutions: imageCompatResolutions,
	                      ...splitVideoModels(videoModels, seedanceModel),
                      videoDurations: videoDurations,
                      videoResolutions: videoResolutions,
                      videoAspectRatios: videoAspectRatios,
                      videoModelRequestProfiles: videoModelRequestProfilesText,
                      tianjiSeedanceModel: tianjiSeedanceModel,
                      seedanceDurations: seedanceDurations,
                      seedanceResolutions: seedanceResolutions,
                      seedanceRatios: seedanceRatios,
                      seedanceGenerateAudio: seedanceGenerateAudio,
                      seedanceWatermark: seedanceWatermark,
                      seedanceEnableWebSearch: seedanceEnableWebSearch,
                      seedanceVirtualPortraits: seedanceVirtualPortraits,
                      tongyiWanxiangTextModels: tongyiWanxiangTextModels,
                      tongyiWanxiangReferenceImageModels: tongyiWanxiangReferenceImageModels,
                      tongyiWanxiangImageModels: tongyiWanxiangImageModels,
                      tongyiWanxiangEditModels: tongyiWanxiangEditModels,
                      tongyiWanxiangDurations: tongyiWanxiangDurations,
                      tongyiWanxiangResolutions: tongyiWanxiangResolutions,
                      tongyiWanxiangRatios: tongyiWanxiangRatios,
                      seedanceUploadMode: seedanceUploadMode,
                      tosConfig: tosConfig,
	                      customPublicUploadConfig: customPublicUploadConfig,
	                      qiniuConfig: qiniuConfig,
	                      initialEmptyProject: newProjectIds.includes(activeProjectId),
	                      onInitialEmptyProjectReady: (value) =>
	                        setNewProjectIds((prev) => prev.filter((item) => item !== value)),
	                      audioModel: audioModels,
                      ttsMusicModel: ttsMusicModel,
                      showToast: showToast2,
                      transitResources: transitResources,
                      addTransitResource: addTransitResource,
                      presetPrompts: presetPrompts,
                      membership: $e,
                      globalTasks: globalTasks,
                      updateGlobalTasks: updateGlobalTasks,
                      onSendToActiveTab: sendToPlugin,
                      customNodeTemplates: edges,
                      onAddCustomNodeTemplate: addCustomNodeTemplate,
                      onDeleteCustomNodeTemplate: deleteCustomNodeTemplate,
                      apiConfigs: apiConfigs,
                      arkTrustedAssetConfig: arkTrustedAssetConfig,
                      setArkTrustedAssetConfig: setArkTrustedAssetConfig,
                      modelProtocolRegistry: modelProtocolRegistry,
                      textModelApiBindings: textModelApiBindings,
                      textModelProtocolBindings: textModelProtocolBindings,
                      imageModelApiBindings: imageModelApiBindings,
	                      imageModelProtocolBindings: imageModelProtocolBindings,
	                      videoModelProtocolBindings: videoModelProtocolBindings,
	                      videoModelApiBindings: videoModelApiBindings,
	                      audioModelProtocolBindings: audioModelProtocolBindings,
	                      audioModelApiBindings: audioModelApiBindings,
	                      seedanceUploadMode: seedanceUploadMode,
                      tosConfig: tosConfig,
                      customPublicUploadConfig: customPublicUploadConfig,
                      qiniuConfig: qiniuConfig,
                      globalPollingInterval: pollingInterval,
                      globalMaxPollingDuration: maxPollingDuration,
                      layeredRunConcurrencyOptions: layeredRunConcurrencyOptions,
                      layeredRunMaxConcurrency: layeredRunMaxConcurrency,
                    },
                    activeProjectId,
                  ) : jsx('div',{
                    role:'status','data-wanjuan-model-config-state':modelConfigurationUnavailable?'unavailable':'loading',
                    className:'h-full flex items-center justify-center text-sm',style:{color:'var(--wj-text-muted)'},
                    children:((globalThis as any).wanjuanI18nRuntime?.getLanguage?.()==='en-US'
                      ?modelConfigurationUnavailable?'Model settings could not be read. Canvas editing is paused to protect this project.':'Loading model settings; canvas editing is paused…'
                      :(globalThis as any).wanjuanI18nRuntime?.getLanguage?.()==='zh-TW'
                        ?modelConfigurationUnavailable?'無法讀取模型設定，已暫停畫布編輯以保護專案。':'正在載入模型設定，已暫停畫布編輯…'
                        :modelConfigurationUnavailable?'无法读取模型配置，已暂停画布编辑以保护项目。':'正在载入模型配置，已暂停画布编辑…'),
                  }),
                }),
                projectGroupPanelOpen &&
                jsx(WanJuanProjectGroupPanel, {
  activeProjectId,
  confirmProjectGroupRename,
  createProjectGroup,
  deleteProjectGroup,
  editingProjectGroupId,
  editingProjectGroupName,
  groupedProjectSections,
  moveProjectToGroup,
  persistProjectGroups,
  projectGroupDraft,
  projectGroupList,
  projectGroupSearch,
  projects,
  renameProjectGroup,
  setActiveProjectId,
  setEditingProjectGroupId,
  setEditingProjectGroupName,
  setProjectGroupDraft,
  setProjectGroupPanelOpen,
  setProjectGroupSearch,
  ungroupedProjectList,
}),
                projectMenuOpen &&
                jsx(WanJuanProjectMenu, {
  handleCreateProject,
  newProjectGroupId,
  newProjectName,
  projectGroupList,
  setNewProjectGroupId,
  setNewProjectName,
  setProjectMenuOpen,
}),
                renameProjectId &&
                jsx(WanJuanRenameProjectDialog, {
  ConfirmRenameProject,
  renameProjectName,
  setRenameProjectId,
  setRenameProjectName,
}),
              ],
            });
}
