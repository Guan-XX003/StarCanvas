/**
 * useSafeEffect20（自 bundle 抽出的后置 useEffect，无组件级前向引用，行为不变）。
 */
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import type { SetAny } from "../lib/app-types";
import { WanJuanIsMusicModel } from "../components/audio-nodes";
import { resolveModelProtocolBindingHelper } from "../lib/model-binding";
declare const chrome: any;

interface UseSafeEffect20Deps {
  audioModels: any;
  setAudioModels: SetAny;
  setTtsMusicModel: SetAny;
  ttsMusicModel: any;
  audioModelProtocolBindings: any;
  modelProtocolRegistry: any;
  modelConfigurationReady: boolean;
}

export function useSafeEffect20(deps: UseSafeEffect20Deps) {
  const {
    audioModels,
    setAudioModels,
    setTtsMusicModel,
    ttsMusicModel,
    audioModelProtocolBindings,
    modelProtocolRegistry,
    modelConfigurationReady,
  } = deps;
  useEffect(() => {
    if (!modelConfigurationReady) return;
    const isMusic = (model: string) => {
      const category = modelProtocolRegistry?.[resolveModelProtocolBindingHelper(audioModelProtocolBindings, model)]?.category;
      return category === 'music' || category !== 'audio' && WanJuanIsMusicModel(model);
    };
	    let parseModelList = (text) => String(text || ``).split(/[\n,，、]+/).map((model) => model.trim()).filter(Boolean),
	      dedupe = (list) => list.filter((item, index, array) => array.indexOf(item) === index),
	      audioModelList = parseModelList(audioModels),
	      musicModelList = parseModelList(ttsMusicModel),
	      musicModels = audioModelList.filter(isMusic),
	      nonMusicModels = musicModelList.filter((model) => !isMusic(model));
	    if (!musicModels.length && !nonMusicModels.length) return;
	    let nextAudioModels = dedupe([...audioModelList.filter((model) => !isMusic(model)), ...nonMusicModels]).join(`
	`),
	      ttsMusicModelText = dedupe([...musicModelList.filter(isMusic), ...musicModels]).join(`
	`);
	    nextAudioModels !== audioModels && setAudioModels(nextAudioModels);
	    ttsMusicModelText !== ttsMusicModel && setTtsMusicModel(ttsMusicModelText);
	    typeof chrome < `u` &&
	      chrome.storage?.local?.set({
	        audioModel: nextAudioModels,
	        ttsMusicModel: ttsMusicModelText
	      });
	  }, [audioModels, ttsMusicModel, audioModelProtocolBindings, modelProtocolRegistry, modelConfigurationReady]);
}
