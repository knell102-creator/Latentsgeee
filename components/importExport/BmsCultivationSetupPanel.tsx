import React, { useEffect, useState } from 'react';
import {
  MajorRealm,
  SaveGameData,
  WorldSettings,
} from '../../types';
import { VIETNAMESE } from '../../constants';
import Button from '../ui/Button';
import CultivationAutoFiller from '../gameSetup/CultivationAutoFiller';
import { RealmSelector } from '../gameSetup/RealmSelector';
import { StreamingConsole } from '../gameSetup/StreamingConsole';
import { parseRealmString } from '../../utils/realmParser';
import { saveGameToIndexedDB } from '../../services/indexedDBService';
import { applyCultivationConfigToImportedSave } from '../../services/bmsCultivationSyncService';

const DEFAULT_MAJORS =
  'Cảnh giới 1 - Cảnh giới 2 - Cảnh giới 3 - Cảnh giới 4 - Cảnh giới 5 - Cảnh giới 6 - Cảnh giới 7 - Cảnh giới 8 - Cảnh giới 9 - Cảnh giới 10';
const DEFAULT_MINORS = 'Tầng 1 - Tầng 2 - Tầng 3 - Tầng 4 - Tầng 5 - Tầng 6 - Tầng 7 - Tầng 8 - Tầng 9 - Tầng 10';

interface BmsCultivationSetupPanelProps {
  importedSaveId?: string;
  importedSaveName: string;
  initialWorldConfig: WorldSettings;
  initialMcRealm: string;
  loadSpecificGameData: (saveId: string) => Promise<SaveGameData | null>;
  onSaved: (
    updatedWorldConfig: WorldSettings,
    updatedMcRealm: string,
    updatedNpcCount: number
  ) => void;
  notify: (
    message: string,
    type: 'success' | 'error' | 'info' | 'warning'
  ) => void;
  onBusyChange?: (busy: boolean) => void;
}

const BmsCultivationSetupPanel: React.FC<BmsCultivationSetupPanelProps> = ({
  importedSaveId,
  importedSaveName,
  initialWorldConfig,
  initialMcRealm,
  loadSpecificGameData,
  onSaved,
  notify,
  onBusyChange,
}) => {
  const [isCultivationEnabled, setIsCultivationEnabled] = useState<boolean>(
    Boolean(initialWorldConfig.isCultivationEnabled)
  );
  const [majorRealmsRaw, setMajorRealmsRaw] = useState<string>(
    initialWorldConfig.cultivationSystem?.majorRealmsRaw || DEFAULT_MAJORS
  );
  const [minorRealmsRaw, setMinorRealmsRaw] = useState<string>(
    initialWorldConfig.cultivationSystem?.minorRealmsRaw || DEFAULT_MINORS
  );
  const [parsedMajors, setParsedMajors] = useState<MajorRealm[]>(
    initialWorldConfig.cultivationSystem?.parsedMajors || []
  );
  const [parsedMinors, setParsedMinors] = useState<string[]>(
    initialWorldConfig.cultivationSystem?.parsedMinors || []
  );
  const [isSystemReady, setIsSystemReady] = useState<boolean>(
    Boolean(initialWorldConfig.cultivationSystem?.isReady)
  );
  const [mcRealm, setMcRealm] = useState<string>(
    initialMcRealm || initialWorldConfig.canhGioiKhoiDau || ''
  );

  const [streamingText, setStreamingText] = useState<string>('');
  const [isStreamingActive, setIsStreamingActive] = useState<boolean>(false);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [progressMessage, setProgressMessage] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [lastSavedNote, setLastSavedNote] = useState<string | null>(null);

  useEffect(() => {
    const enabled = Boolean(initialWorldConfig.isCultivationEnabled);
    const majRaw =
      initialWorldConfig.cultivationSystem?.majorRealmsRaw || DEFAULT_MAJORS;
    const minRaw =
      initialWorldConfig.cultivationSystem?.minorRealmsRaw || DEFAULT_MINORS;
    const pMaj =
      initialWorldConfig.cultivationSystem?.parsedMajors?.length
        ? initialWorldConfig.cultivationSystem.parsedMajors
        : parseRealmString(majRaw).map((name) => ({ name, levels: 4 }));
    const pMin =
      initialWorldConfig.cultivationSystem?.parsedMinors?.length
        ? initialWorldConfig.cultivationSystem.parsedMinors
        : parseRealmString(minRaw);

    setIsCultivationEnabled(enabled);
    setMajorRealmsRaw(majRaw);
    setMinorRealmsRaw(minRaw);
    setParsedMajors(pMaj);
    setParsedMinors(pMin);
    setIsSystemReady(
      Boolean(initialWorldConfig.cultivationSystem?.isReady ?? pMaj.length > 0)
    );
    setMcRealm(initialMcRealm || initialWorldConfig.canhGioiKhoiDau || '');
    setHasUnsavedChanges(false);
    setLastSavedNote(null);
    setStreamingText('');
    setIsStreamingActive(false);
  }, [importedSaveId, initialWorldConfig, initialMcRealm]);

  useEffect(() => {
    onBusyChange?.(isApplying || isStreamingActive);
  }, [isApplying, isStreamingActive, onBusyChange]);

  const applyParsedSystemToLocalState = (
    majRaw: string,
    minRaw: string,
    forceDefaultMcRealm: boolean = false
  ) => {
    const majors = parseRealmString(majRaw);
    const minors = parseRealmString(minRaw);
    if (majors.length === 0 || minors.length === 0) {
      notify(
        'Vui lòng nhập ít nhất 1 Đại Cảnh Giới và 1 Tiểu Cảnh Giới hợp lệ (phân cách bằng dấu " - ").',
        'warning'
      );
      return false;
    }

    setParsedMajors(majors.map((name) => ({ name, levels: minors.length })));
    setParsedMinors(minors);
    setIsSystemReady(true);

    const lowestRealm = `${majors[0]} ${minors[0]}`;
    const mcMatchesNew =
      !forceDefaultMcRealm &&
      mcRealm &&
      mcRealm !== VIETNAMESE.mortalRealmName &&
      majors.some((m) => mcRealm.startsWith(m));

    if (!mcMatchesNew) {
      setMcRealm(lowestRealm);
    }
    setHasUnsavedChanges(true);
    setLastSavedNote(null);
    return true;
  };

  const handleToggleCultivation = (checked: boolean) => {
    setIsCultivationEnabled(checked);
    setHasUnsavedChanges(true);
    setLastSavedNote(null);

    if (checked) {
      const majRaw = majorRealmsRaw.trim() || DEFAULT_MAJORS;
      const minRaw = minorRealmsRaw.trim() || DEFAULT_MINORS;
      setMajorRealmsRaw(majRaw);
      setMinorRealmsRaw(minRaw);

      const majors = parseRealmString(majRaw);
      const minors = parseRealmString(minRaw);
      if (majors.length > 0 && minors.length > 0) {
        setParsedMajors(majors.map((name) => ({ name, levels: minors.length })));
        setParsedMinors(minors);
        setIsSystemReady(true);
        if (!mcRealm || mcRealm === VIETNAMESE.mortalRealmName) {
          setMcRealm(`${majors[0]} ${minors[0]}`);
        }
      }
    }
  };

  const handleSaveToImportedSave = async () => {
    if (!importedSaveId) {
      notify('Không tìm thấy ID bản lưu vừa nhập trong bộ nhớ cục bộ.', 'error');
      return;
    }

    if (isCultivationEnabled) {
      const majors = parseRealmString(majorRealmsRaw);
      const minors = parseRealmString(minorRealmsRaw);
      if (majors.length === 0 || minors.length === 0) {
        notify(
          'Hệ thống tu luyện đang bật nhưng thiếu Đại Cảnh Giới hoặc Tiểu Cảnh Giới hợp lệ.',
          'warning'
        );
        return;
      }
    }

    setIsApplying(true);
    setProgressMessage('Đang đọc bản lưu từ bộ nhớ cục bộ...');
    try {
      const existingData = await loadSpecificGameData(importedSaveId);
      if (!existingData) {
        throw new Error('Không đọc được dữ liệu bản lưu trong IndexedDB.');
      }

      const result = await applyCultivationConfigToImportedSave(
        existingData.knowledgeBase,
        {
          isCultivationEnabled,
          majorRealmsRaw,
          minorRealmsRaw,
          mcRealm,
        },
        (msg) => setProgressMessage(msg)
      );

      setProgressMessage('Đang lưu thay đổi vào IndexedDB...');
      await saveGameToIndexedDB(
        result.updatedKb,
        existingData.gameMessages,
        existingData.name || importedSaveName,
        importedSaveId
      );

      if (isCultivationEnabled) {
        setParsedMajors(result.updatedWorldConfig.cultivationSystem.parsedMajors);
        setParsedMinors(result.updatedWorldConfig.cultivationSystem.parsedMinors);
        setIsSystemReady(true);
        setMcRealm(result.finalMcRealm);
      }

      setHasUnsavedChanges(false);
      const statusText = isCultivationEnabled
        ? `Đã lưu hệ thống tu luyện mới (MC: ${result.finalMcRealm}, đồng bộ ${result.updatedNpcCount} NPC).`
        : `Đã tắt hệ thống tu luyện (đưa MC và ${result.updatedNpcCount} NPC về Người Thường).`;
      setLastSavedNote(statusText);
      notify(statusText, 'success');
      onSaved(
        result.updatedWorldConfig,
        result.finalMcRealm,
        result.updatedNpcCount
      );
    } catch (e) {
      console.error('Error applying cultivation config to imported BMS save:', e);
      notify(
        `Lỗi cập nhật hệ thống tu luyện: ${
          e instanceof Error ? e.message : String(e)
        }`,
        'error'
      );
    } finally {
      setIsApplying(false);
      setProgressMessage(null);
    }
  };

  return (
    <div className="pt-3 mt-2 border-t border-emerald-700/40 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor="bmsImportCultivationToggle"
          className="flex items-center gap-2.5 cursor-pointer select-none"
        >
          <input
            id="bmsImportCultivationToggle"
            type="checkbox"
            checked={isCultivationEnabled}
            onChange={(e) => handleToggleCultivation(e.target.checked)}
            disabled={isApplying || isStreamingActive}
            className="h-4 w-4 text-emerald-500 border-gray-500 rounded focus:ring-emerald-500 bg-gray-800"
          />
          <span className="text-sm font-semibold text-emerald-200">
            {VIETNAMESE.enableCultivationSystemLabel}
          </span>
        </label>
        {hasUnsavedChanges && (
          <span className="text-xs text-amber-300 font-medium whitespace-nowrap">
            Chưa lưu thay đổi
          </span>
        )}
      </div>

      {isCultivationEnabled ? (
        <div className="space-y-3 bg-gray-900/60 border border-emerald-800/40 rounded-lg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-xs font-bold text-indigo-300 uppercase tracking-wider">
              Thiết Lập &amp; Phân Tích Hệ Thống Tu Luyện
            </h5>
          </div>

          <CultivationAutoFiller
            worldContext={initialWorldConfig.settingDescription || ''}
            npcs={[]}
            onGenerated={(major, minor) => {
              setMajorRealmsRaw(major);
              setMinorRealmsRaw(minor);
              applyParsedSystemToLocalState(major, minor, true);
            }}
            onNestedChange={() => {}}
            batchUpdateNPCs={() => {}}
            setStreamingText={setStreamingText}
            setIsStreamingActive={setIsStreamingActive}
          />

          {(isStreamingActive || streamingText) && (
            <StreamingConsole
              streamingText={streamingText}
              isStreamingActive={isStreamingActive}
              onClose={() => setStreamingText('')}
            />
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="bmsMajorRealmsInput"
              className="block text-xs font-medium text-gray-300"
            >
              Đại Cảnh Giới (VD: Luyện Khí - Trúc Cơ - Kim Đan)
            </label>
            <textarea
              id="bmsMajorRealmsInput"
              value={majorRealmsRaw}
              onChange={(e) => {
                setMajorRealmsRaw(e.target.value);
                setHasUnsavedChanges(true);
                setLastSavedNote(null);
              }}
              rows={2}
              disabled={isApplying || isStreamingActive}
              className="w-full p-2 bg-gray-800 border border-gray-700 rounded text-sm text-gray-100 focus:border-indigo-500 focus:outline-none"
              placeholder="Luyện Khí - Trúc Cơ - Kim Đan..."
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="bmsMinorRealmsInput"
              className="block text-xs font-medium text-gray-300"
            >
              Tiểu Cảnh Giới (VD: 1 Tầng - 9 Tầng hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ)
            </label>
            <input
              id="bmsMinorRealmsInput"
              type="text"
              value={minorRealmsRaw}
              onChange={(e) => {
                setMinorRealmsRaw(e.target.value);
                setHasUnsavedChanges(true);
                setLastSavedNote(null);
              }}
              disabled={isApplying || isStreamingActive}
              className="w-full p-2 bg-gray-800 border border-gray-700 rounded text-sm text-gray-100 focus:border-indigo-500 focus:outline-none"
              placeholder="1 Tầng - 9 Tầng hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ"
            />
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isApplying || isStreamingActive}
            onClick={() => applyParsedSystemToLocalState(majorRealmsRaw, minorRealmsRaw)}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white border-none whitespace-nowrap"
          >
            Thiết Lập &amp; Cập Nhật Hệ Thống
          </Button>

          <RealmSelector
            label="Cảnh Giới Hiện Tại Của Nhân Vật Chính"
            id="bmsMcRealmSelector"
            value={mcRealm}
            onChange={(val) => {
              setMcRealm(val);
              setHasUnsavedChanges(true);
              setLastSavedNote(null);
            }}
            majorOptions={parsedMajors}
            minorOptions={parsedMinors}
            isReady={isSystemReady}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <span className="text-xs text-gray-400">
              Khi lưu sẽ đồng bộ cảnh giới &amp; chỉ số cho MC và toàn bộ NPC hiện có.
            </span>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSaveToImportedSave}
              isLoading={isApplying}
              disabled={isApplying || isStreamingActive || !importedSaveId}
              loadingText="Đang đồng bộ..."
              className="bg-emerald-600 hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              Áp Dụng &amp; Lưu Vào Save
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 bg-gray-900/50 border border-gray-700/60 rounded-lg p-3">
          <p className="text-xs text-gray-300 leading-relaxed">
            {VIETNAMESE.cultivationSystemDisabledNote}
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs text-gray-400">
              MC và toàn bộ NPC hiện có sẽ được đưa về trạng thái Người Thường.
            </span>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSaveToImportedSave}
              isLoading={isApplying}
              disabled={isApplying || !importedSaveId}
              loadingText="Đang cập nhật..."
              className="bg-amber-600 hover:bg-amber-700 whitespace-nowrap shrink-0"
            >
              Áp Dụng &amp; Lưu (Tắt Tu Luyện)
            </Button>
          </div>
        </div>
      )}

      {progressMessage && (
        <p className="text-xs text-sky-300 font-medium">{progressMessage}</p>
      )}
      {lastSavedNote && !hasUnsavedChanges && (
        <p className="text-xs text-emerald-300 font-medium">{lastSavedNote}</p>
      )}
    </div>
  );
};

export default BmsCultivationSetupPanel;
