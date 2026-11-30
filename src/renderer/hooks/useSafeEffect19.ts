/**
 * useSafeEffect19（自 bundle 抽出的后置 useEffect，无组件级前向引用，行为不变）。
 */
import { useEffect, useRef, useState, useMemo, useCallback, useSyncExternalStore } from "react";
import type { ApiConfig, SetAny } from "../lib/app-types";
import { getManagedRelayRuntimeVersion, subscribeManagedRelayRuntime, wanjuanBoundConnectionKey, wanjuanResolveManagedRelayConfig, withoutManagedRelayPlaceholder } from "../lib/managed-relay";

interface UseSafeEffect19Deps {
  apiConfigs: ApiConfig[];
  audioApiConfigId: any;
  imageApiConfigId: any;
  setAudioApiKey: SetAny;
  setAudioApiUrl: SetAny;
  setImageApiKey: SetAny;
  setImageApiUrl: SetAny;
  setTextApiKey: SetAny;
  setTextApiUrl: SetAny;
  setVideoApiKey: SetAny;
  setVideoApiUrl: SetAny;
  textApiConfigId: any;
  videoApiConfigId: any;
}

export function useSafeEffect19(deps: UseSafeEffect19Deps) {
  const managedRelayVersion = useSyncExternalStore(
    subscribeManagedRelayRuntime,
    getManagedRelayRuntimeVersion,
    getManagedRelayRuntimeVersion,
  );
  const {
    apiConfigs,
    audioApiConfigId,
    imageApiConfigId,
    setAudioApiKey,
    setAudioApiUrl,
    setImageApiKey,
    setImageApiUrl,
    setTextApiKey,
    setTextApiUrl,
    setVideoApiKey,
    setVideoApiUrl,
    textApiConfigId,
    videoApiConfigId,
  } = deps;
  useEffect(() => {
    const runtimeConfig = (id: string) => {
      // An additive model import must not silently change category defaults.
      const config = apiConfigs.length
        ? apiConfigs.find(row => row?.id === id)
        : wanjuanResolveManagedRelayConfig(apiConfigs, id);
      return config ? { ...config, key: wanjuanBoundConnectionKey(config) } : undefined;
    };
    let textConfig = runtimeConfig(textApiConfigId);
    textConfig && (setTextApiUrl(textConfig.url), setTextApiKey(textConfig.key));
    let imageConfig = runtimeConfig(imageApiConfigId);
    imageConfig && (setImageApiUrl(imageConfig.url), setImageApiKey(imageConfig.key));
    let videoConfig = runtimeConfig(videoApiConfigId);
    videoConfig && (setVideoApiUrl(videoConfig.url), setVideoApiKey(videoConfig.key));
    let audioConfig = runtimeConfig(audioApiConfigId);
    audioConfig && (setAudioApiUrl(audioConfig.url), setAudioApiKey(audioConfig.key));
    if (!textConfig) setTextApiKey(withoutManagedRelayPlaceholder);
    if (!imageConfig) setImageApiKey(withoutManagedRelayPlaceholder);
    if (!videoConfig) setVideoApiKey(withoutManagedRelayPlaceholder);
    if (!audioConfig) setAudioApiKey(withoutManagedRelayPlaceholder);
  }, [apiConfigs, textApiConfigId, imageApiConfigId, videoApiConfigId, audioApiConfigId, managedRelayVersion]);
}
