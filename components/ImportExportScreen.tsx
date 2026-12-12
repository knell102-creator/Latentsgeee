import React, { useState, useEffect, useCallback, useRef, ChangeEvent } from 'react';
import { GameScreen, SaveGameMeta, StorageType, SaveGameData, WorldSettings, SillyTavernCardData } from '../types';
import Button from './ui/Button';
import Spinner from './ui/Spinner';
import { VIETNAMESE, APP_VERSION } from '../constants';
import pako from 'pako';
import { reconstructSnapshotsForExport } from '../utils/gameLogicUtils';
import { saveGameToIndexedDB } from '../services/indexedDBService';
import {
  isSupportedImportFile,
  detectExternalJsonFile,
  convertBmsSaveToNativeSave,
  convertBmsPresetToWorldSettings,
  revectorizeBmsItems,
  BmsConversionSummary,
  PENDING_EXTERNAL_PRESET_KEY,
} from '../services/externalSaveAdapter';
import SillyTavernCardModal from './sillytavern/SillyTavernCardModal';
import { parseSillyTavernCardJson } from '../services/sillyTavernCardService';
import BmsCultivationSetupPanel from './importExport/BmsCultivationSetupPanel';

// Helper function to format bytes
function formatBytes(bytes: number | undefined, decimals: number = 2): string {
  if (bytes === undefined || bytes === null || bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  if (i < 0 || i >= sizes.length) return '0 Bytes';
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

interface ImportExportScreenProps {
  setCurrentScreen: (screen: GameScreen) => void;
  storageType: StorageType;
  notify: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
  fetchSaveGames: () => Promise<SaveGameMeta[]>;
  loadSpecificGameData: (saveId: string) => Promise<SaveGameData | null>;
  importGameData: (gameData: Omit<SaveGameData, 'id' | 'timestamp'> & { name: string }) => Promise<void>;
  onStartFromWorldSettings?: (settings: WorldSettings, rawAvatarData?: string | null) => Promise<void>;
}

const ImportExportScreen: React.FC<ImportExportScreenProps> = ({
  setCurrentScreen,
  storageType,
  notify,
  fetchSaveGames,
  loadSpecificGameData,
  importGameData,
  onStartFromWorldSettings,
}) => {
  const [saveSlots, setSaveSlots] = useState<SaveGameMeta[]>([]);
  const [selectedSaveForExport, setSelectedSaveForExport] = useState<string | null>(null);
  const [isFetchingSlots, setIsFetchingSlots] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [fileToImport, setFileToImport] = useState<File | null>(null);
  const [bmsImportSummary, setBmsImportSummary] = useState<{
    summary: BmsConversionSummary;
    importedSaveId?: string;
    importedSaveName: string;
    worldConfig: WorldSettings;
    mcRealm: string;
  } | null>(null);
  const [isCultivationBusy, setIsCultivationBusy] = useState(false);
  const [isRevectorizing, setIsRevectorizing] = useState(false);
  const [revectorizeProgress, setRevectorizeProgress] = useState<{ current: number; total: number } | null>(null);
  const [isSillyTavernModalOpen, setIsSillyTavernModalOpen] = useState(false);
  const [stModalInitialFile, setStModalInitialFile] = useState<File | null>(null);
  const [stModalInitialCard, setStModalInitialCard] = useState<SillyTavernCardData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadSaveSlots = useCallback(async () => {
    setIsFetchingSlots(true);
    try {
      const fetchedSaves = await fetchSaveGames();
      setSaveSlots(fetchedSaves);
      return fetchedSaves;
    } catch (e) {
      console.error("Error fetching save games for import/export:", e);
      notify(VIETNAMESE.errorLoadingGame + (e instanceof Error ? `: ${e.message}` : ''), 'error');
      return [];
    } finally {
      setIsFetchingSlots(false);
    }
  }, [fetchSaveGames, notify]);

  useEffect(() => {
    loadSaveSlots();
  }, [loadSaveSlots]);

  const handleExport = async (optimized: boolean = false) => {
    if (!selectedSaveForExport) {
      notify(VIETNAMESE.noSaveSelectedForExport, 'error');
      return;
    }
    setIsExporting(true);
    try {
      let gameData = await loadSpecificGameData(selectedSaveForExport);
      if (!gameData) {
        notify(VIETNAMESE.errorLoadingGame + ": Không tìm thấy file lưu để xuất.", 'error');
        setIsExporting(false);
        return;
      }

      if (!optimized) {
        gameData = reconstructSnapshotsForExport(gameData);
      }

      const exportData: SaveGameData = {
        name: gameData.name,
        timestamp: gameData.timestamp instanceof Date ? gameData.timestamp.toISOString() : gameData.timestamp,
        knowledgeBase: gameData.knowledgeBase,
        gameMessages: gameData.gameMessages,
        appVersion: gameData.appVersion || APP_VERSION,
      };

      const jsonString = JSON.stringify(exportData, null, 2);
      let blob: Blob;
      let fileName: string;

      let safeName = gameData.name.replace(/[^a-z0-9_-\s]/gi, '').replace(/\s+/g, '-').toLowerCase();
      if (!safeName) safeName = 'daodoai-exported-save';

      if (optimized) {
        const compressed = pako.gzip(jsonString);
        blob = new Blob([compressed], { type: 'application/gzip' });
        fileName = `${safeName}.sav.gz`;
      } else {
        blob = new Blob([jsonString], { type: 'application/json' });
        fileName = `${safeName}.json`;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = fileName;
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      notify(optimized ? "Xuất file tối ưu thành công!" : VIETNAMESE.dataExportedSuccess, 'success');
    } catch (e) {
      console.error("Error exporting game data:", e);
      notify(VIETNAMESE.errorExportingData + (e instanceof Error ? `: ${e.message}` : ''), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      const check = isSupportedImportFile(selected);
      if (!check.ok) {
        notify('Vui lòng chọn file có phần mở rộng .json, .gz, .sav.gz hoặc ảnh Card .png.', 'error');
        setFileToImport(null);
        return;
      }
      setFileToImport(selected);
      setBmsImportSummary(null);
    } else {
      setFileToImport(null);
    }
  };

  const handleImport = async () => {
    if (!fileToImport) {
      notify(VIETNAMESE.noFileSelectedForImport, 'error');
      return;
    }
    setIsImporting(true);
    setBmsImportSummary(null);
    try {
      const fileCheck = isSupportedImportFile(fileToImport);
      if (!fileCheck.ok) {
        throw new Error('Định dạng file không được hỗ trợ. Chỉ chấp nhận .json, .gz, .sav.gz hoặc Card .png.');
      }

      if (fileCheck.isPng) {
        setStModalInitialCard(null);
        setStModalInitialFile(fileToImport);
        setIsSillyTavernModalOpen(true);
        setFileToImport(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }

      let fileContent: string;
      if (fileCheck.isGzip) {
        const fileBuffer = await fileToImport.arrayBuffer();
        fileContent = pako.inflate(new Uint8Array(fileBuffer), { to: 'string' });
      } else {
        fileContent = await fileToImport.text();
      }

      const detection = detectExternalJsonFile(fileContent);

      if (detection.kind === 'SILLYTAVERN_CARD') {
        const parsedCard = parseSillyTavernCardJson(detection.data, undefined, fileToImport.name);
        setStModalInitialFile(null);
        setStModalInitialCard(parsedCard);
        setIsSillyTavernModalOpen(true);
        setFileToImport(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }

      if (detection.kind === 'BMS_PRESET') {
        const convertedSettings = convertBmsPresetToWorldSettings(detection.data);
        localStorage.setItem(PENDING_EXTERNAL_PRESET_KEY, JSON.stringify(convertedSettings));
        notify(
          `Đã nhận diện File Preset Thế Giới BMS-TG (${detection.data.character?.name || 'Nhân vật'})! Đang chuyển sang Thiết Lập Thế Giới...`,
          'success'
        );
        setFileToImport(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        setCurrentScreen(GameScreen.GameSetup);
        return;
      }

      if (detection.kind === 'NATIVE_PRESET') {
        localStorage.setItem(PENDING_EXTERNAL_PRESET_KEY, JSON.stringify(detection.data));
        notify('Đã nhận diện File Thiết Lập Thế Giới! Đang chuyển sang Thiết Lập Thế Giới...', 'success');
        setFileToImport(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        setCurrentScreen(GameScreen.GameSetup);
        return;
      }

      if (detection.kind === 'BMS_SAVE') {
        const { saveData, summary } = convertBmsSaveToNativeSave(detection.data, fileToImport.name);
        await importGameData(saveData);

        const updatedSlots = await loadSaveSlots();
        const latestMatched = updatedSlots.find((s) => s.name.startsWith(saveData.name));

        setBmsImportSummary({
          summary,
          importedSaveId: latestMatched?.id,
          importedSaveName: latestMatched?.name || saveData.name,
          worldConfig: saveData.knowledgeBase.worldConfig!,
          mcRealm: saveData.knowledgeBase.playerStats.realm,
        });

        setFileToImport(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }

      if (detection.kind === 'NATIVE_SAVE') {
        const parsedData = detection.data;
        const jsonFilename = fileToImport.name;
        let saveNameFromFilename = jsonFilename.substring(0, jsonFilename.lastIndexOf('.'));
        if (jsonFilename.toLowerCase().endsWith('.sav.gz')) {
          saveNameFromFilename = jsonFilename.substring(0, jsonFilename.toLowerCase().lastIndexOf('.sav.gz'));
        } else if (jsonFilename.toLowerCase().endsWith('.json') || jsonFilename.toLowerCase().endsWith('.gz')) {
          saveNameFromFilename = jsonFilename.substring(0, jsonFilename.lastIndexOf('.'));
        }
        saveNameFromFilename = saveNameFromFilename || jsonFilename;

        const dataToImport: Omit<SaveGameData, 'id' | 'timestamp'> & { name: string } = {
          name: saveNameFromFilename,
          knowledgeBase: parsedData.knowledgeBase,
          gameMessages: parsedData.gameMessages,
          appVersion: parsedData.appVersion || APP_VERSION,
        };

        await importGameData(dataToImport);
        setFileToImport(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        await loadSaveSlots();
        return;
      }

      throw new Error(detection.reason || VIETNAMESE.invalidJsonFile);
    } catch (e) {
      console.error("Error importing game data:", e);
      const errorMessage = e instanceof Error ? e.message : String(e);
      if (errorMessage.includes("JSON.parse") || errorMessage.toLowerCase().includes("decode")) {
        notify(VIETNAMESE.invalidJsonFile + ": Lỗi phân tích cú pháp JSON hoặc giải nén.", 'error');
      } else {
        notify(VIETNAMESE.errorImportingData + `: ${errorMessage}`, 'error');
      }
    } finally {
      setIsImporting(false);
    }
  };

  const handleRevectorizeImportedSave = async () => {
    if (!bmsImportSummary || !bmsImportSummary.importedSaveId) {
      notify('Không tìm thấy bản lưu vừa nhập để tái vector hóa.', 'error');
      return;
    }
    const { importedSaveId, importedSaveName, summary } = bmsImportSummary;
    if (summary.pendingRevectorizeItems.length === 0) return;

    setIsRevectorizing(true);
    setRevectorizeProgress({ current: 0, total: summary.pendingRevectorizeItems.length });
    try {
      const existingData = await loadSpecificGameData(importedSaveId);
      if (!existingData) {
        throw new Error('Không đọc được dữ liệu bản lưu trong IndexedDB.');
      }

      const updatedKb = await revectorizeBmsItems(
        existingData.knowledgeBase,
        summary.pendingRevectorizeItems,
        (current, total) => setRevectorizeProgress({ current, total })
      );

      await saveGameToIndexedDB(
        updatedKb,
        existingData.gameMessages,
        existingData.name || importedSaveName,
        importedSaveId
      );

      setBmsImportSummary((prev) =>
        prev
          ? {
              ...prev,
              summary: {
                ...prev.summary,
                acceptedVectorCount:
                  prev.summary.acceptedVectorCount + prev.summary.pendingRevectorizeItems.length,
                mismatchedVectorCount: 0,
                missingVectorCount: 0,
                pendingRevectorizeItems: [],
              },
            }
          : null
      );

      notify('Đã tái vector hóa toàn bộ ký ức RAG theo model embedding hiện tại!', 'success');
      await loadSaveSlots();
    } catch (e) {
      console.error('Error re-vectorizing BMS save:', e);
      notify(`Lỗi tái vector hóa: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setIsRevectorizing(false);
      setRevectorizeProgress(null);
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleString('vi-VN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-start bg-gray-800 p-4 py-8 sm:p-6">
      <div className="w-full max-w-2xl bg-gray-900 shadow-2xl rounded-xl p-6 sm:p-8">
        <div className="flex justify-between items-center mb-8">
          <h2 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-lime-400 via-green-500 to-emerald-600">
            {VIETNAMESE.importExportScreenTitle} (Cục bộ)
          </h2>
          <Button variant="ghost" onClick={() => setCurrentScreen(GameScreen.Initial)}>
            {VIETNAMESE.goBackButton}
          </Button>
        </div>

        <section className="mb-10">
          <h3 className="text-2xl font-semibold text-green-400 mb-4 pb-2 border-b border-gray-700">{VIETNAMESE.exportSectionTitle}</h3>
          {isFetchingSlots && <Spinner text="Đang tải danh sách lưu..." size="sm" className="my-4" />}
          {!isFetchingSlots && saveSlots.length === 0 && (
            <p className="text-gray-400 italic">{VIETNAMESE.noSaveGamesFound}</p>
          )}
          {!isFetchingSlots && saveSlots.length > 0 && (
            <div className="space-y-3 mb-4 max-h-60 overflow-y-auto custom-scrollbar pr-2">
              <label htmlFor="saveToExport" className="block text-sm font-medium text-gray-300 mb-1">{VIETNAMESE.selectSaveToExport}</label>
              <select
                id="saveToExport"
                value={selectedSaveForExport || ''}
                onChange={(e) => setSelectedSaveForExport(e.target.value)}
                className="w-full p-3 bg-gray-700 border border-gray-600 rounded-md shadow-sm focus:ring-green-500 focus:border-green-500 text-gray-100 transition-colors"
              >
                <option value="" disabled>-- Chọn một file --</option>
                {saveSlots.map(slot => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name} {slot.turnCount !== undefined ? `[Lượt: ${slot.turnCount}]` : ''} ({formatDate(new Date(slot.timestamp))})
                    {slot.size !== undefined ? ` - ${formatBytes(slot.size)}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              variant="primary"
              className="bg-green-600 hover:bg-green-700 focus:ring-green-500 flex-1"
              onClick={() => handleExport(false)}
              isLoading={isExporting}
              disabled={!selectedSaveForExport || isFetchingSlots}
              loadingText={VIETNAMESE.exportingData}
            >
              {VIETNAMESE.exportSelectedButton} (Đầy đủ .json)
            </Button>
            <Button
              variant="primary"
              className="bg-teal-600 hover:bg-teal-700 focus:ring-teal-500 flex-1"
              onClick={() => handleExport(true)}
              isLoading={isExporting}
              disabled={!selectedSaveForExport || isFetchingSlots}
              loadingText="Đang nén & xuất..."
            >
              Xuất Tối Ưu (.sav.gz)
            </Button>
          </div>
        </section>

        <section>
          <h3 className="text-2xl font-semibold text-sky-400 mb-4 pb-2 border-b border-gray-700">{VIETNAMESE.importSectionTitle}</h3>
          <div className="mb-4 p-3 rounded-lg bg-sky-950/30 border border-sky-700/40 text-xs text-sky-200 space-y-1">
            <p className="font-semibold text-sky-300">Định dạng được hỗ trợ tự động nhận diện:</p>
            <ul className="list-disc list-inside space-y-0.5 text-gray-300">
              <li>File Save gốc của game (<span className="font-mono">.json</span>, <span className="font-mono">.sav.gz</span>)</li>
              <li>File Save của <strong>Bách Mật Thành Tiên / Bách Mật Sáng Thế (BMS-TG)</strong> (<span className="font-mono">BMS-TG-save-*.json</span>)</li>
              <li>File Preset Thế Giới <strong>BMS-TG</strong> (<span className="font-mono">BMS-TG-Preset.json</span>) — tự động nạp vào Tạo Thế Giới</li>
              <li>Character Card <strong>SillyTavern</strong> (<span className="font-mono">.png</span> V1/V2/V3 hoặc <span className="font-mono">.json</span>) — trích xuất Avatar, Lorebook &amp; chơi ngay</li>
            </ul>
          </div>

          <div className="mb-5 p-4 rounded-xl bg-indigo-950/40 border border-indigo-600/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-indigo-300">Nạp Card &amp; Thư Viện SillyTavern (.png / .json)</h4>
              <p className="text-xs text-gray-300 mt-0.5">
                Chọn vai trò MC hoặc NPC, dịch tự động tiếng Việt, giữ First Message và quản lý kho Card đã lưu.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setStModalInitialFile(null);
                setStModalInitialCard(null);
                setIsSillyTavernModalOpen(true);
              }}
              className="bg-indigo-600 hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              Mở Trình Nạp Card
            </Button>
          </div>

          <div className="mb-4">
            <label htmlFor="jsonFile" className="block text-sm font-medium text-gray-300 mb-1">{VIETNAMESE.selectJsonFile} (hoặc .gz, .sav.gz, Card .png)</label>
            <input
              type="file"
              id="jsonFile"
              ref={fileInputRef}
              accept=".json,.gz,.sav.gz,.png,image/png,application/json,application/gzip"
              onChange={handleFileChange}
              className="w-full p-2 text-sm text-gray-300 bg-gray-700 border border-gray-600 rounded-md file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-sky-500 file:text-white hover:file:bg-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
            {fileToImport && <p className="text-xs text-gray-400 mt-1">Đã chọn: {fileToImport.name}</p>}
          </div>
          <Button
            variant="primary"
            className="bg-sky-600 hover:bg-sky-700 focus:ring-sky-500 w-full"
            onClick={handleImport}
            isLoading={isImporting}
            disabled={!fileToImport}
            loadingText={VIETNAMESE.importingData}
          >
            {VIETNAMESE.importFileButton}
          </Button>

          {bmsImportSummary && (
            <div className="mt-5 p-4 rounded-lg bg-emerald-950/40 border border-emerald-600/50 text-sm text-gray-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-emerald-300">
                  Đã chuyển đổi & nhập thành công File Save BMS-TG
                </h4>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-900/70 text-emerald-200">
                  {bmsImportSummary.summary.genre}
                </span>
              </div>
              <p className="text-xs text-gray-300">
                Tên lưu: <strong className="text-white">{bmsImportSummary.importedSaveName}</strong> | Nhân vật:{' '}
                <strong className="text-amber-300">{bmsImportSummary.summary.characterName}</strong>
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div className="bg-gray-800/70 p-2 rounded">Lượt chơi: <strong className="text-white">{bmsImportSummary.summary.turnCount}</strong></div>
                <div className="bg-gray-800/70 p-2 rounded">NPC: <strong className="text-white">{bmsImportSummary.summary.npcCount}</strong></div>
                <div className="bg-gray-800/70 p-2 rounded">Kỹ năng: <strong className="text-white">{bmsImportSummary.summary.skillCount}</strong></div>
                <div className="bg-gray-800/70 p-2 rounded">Trạng thái: <strong className="text-white">{bmsImportSummary.summary.statusEffectCount}</strong></div>
                <div className="bg-gray-800/70 p-2 rounded">Vật phẩm/Đặc biệt: <strong className="text-white">{bmsImportSummary.summary.specialItemCount}</strong></div>
                <div className="bg-gray-800/70 p-2 rounded">Tri thức/Địa điểm: <strong className="text-white">{bmsImportSummary.summary.knowledgeLoreCount + bmsImportSummary.summary.locationCount}</strong></div>
              </div>

              <BmsCultivationSetupPanel
                importedSaveId={bmsImportSummary.importedSaveId}
                importedSaveName={bmsImportSummary.importedSaveName}
                initialWorldConfig={bmsImportSummary.worldConfig}
                initialMcRealm={bmsImportSummary.mcRealm}
                loadSpecificGameData={loadSpecificGameData}
                onSaved={(updatedWorldConfig, updatedMcRealm) => {
                  setBmsImportSummary((prev) =>
                    prev
                      ? {
                          ...prev,
                          worldConfig: updatedWorldConfig,
                          mcRealm: updatedMcRealm,
                        }
                      : null
                  );
                  loadSaveSlots();
                }}
                notify={notify}
                onBusyChange={setIsCultivationBusy}
              />

              {(bmsImportSummary.summary.mismatchedVectorCount > 0 ||
                bmsImportSummary.summary.missingVectorCount > 0) && (
                <div className="p-3 rounded bg-amber-950/40 border border-amber-600/40 text-xs space-y-2">
                  <p className="text-amber-200">
                    Vector RAG hiện tương thích: <strong>{bmsImportSummary.summary.acceptedVectorCount}</strong>.{' '}
                    {bmsImportSummary.summary.mismatchedVectorCount > 0 && (
                      <>
                        Có <strong>{bmsImportSummary.summary.mismatchedVectorCount}</strong> vector khác số chiều
                        (không khớp {bmsImportSummary.summary.expectedEmbeddingDim} chiều của model hiện tại).{' '}
                      </>
                    )}
                    {bmsImportSummary.summary.missingVectorCount > 0 && (
                      <>
                        Có <strong>{bmsImportSummary.summary.missingVectorCount}</strong> mục chưa có vector.
                      </>
                    )}
                  </p>
                  {bmsImportSummary.summary.pendingRevectorizeItems.length > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleRevectorizeImportedSave}
                      isLoading={isRevectorizing}
                      loadingText={
                        revectorizeProgress
                          ? `Đang tạo vector (${revectorizeProgress.current}/${revectorizeProgress.total})...`
                          : 'Đang tái vector hóa...'
                      }
                      className="bg-amber-600 hover:bg-amber-700 text-white border-none"
                    >
                      Tái Vector Hóa RAG ({bmsImportSummary.summary.pendingRevectorizeItems.length} mục)
                    </Button>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isCultivationBusy || isRevectorizing}
                  onClick={() => setCurrentScreen(GameScreen.LoadGameSelection)}
                  className="bg-emerald-600 hover:bg-emerald-700"
                >
                  Đi tới Tải Game
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>

      <SillyTavernCardModal
        isOpen={isSillyTavernModalOpen}
        onClose={() => {
          setIsSillyTavernModalOpen(false);
          setStModalInitialFile(null);
          setStModalInitialCard(null);
        }}
        initialFile={stModalInitialFile}
        initialCard={stModalInitialCard}
        onApplyToSetup={({ worldSettings, playerAvatarData }) => {
          const payload: WorldSettings = {
            ...worldSettings,
            playerAvatarUrl: playerAvatarData || worldSettings.playerAvatarUrl,
          };
          localStorage.setItem(PENDING_EXTERNAL_PRESET_KEY, JSON.stringify(payload));
          notify(
            `Đã chuyển Card "${worldSettings.sillyTavernCardMeta?.cardName || worldSettings.playerName}" sang màn hình Tạo Thế Giới!`,
            'success'
          );
          setCurrentScreen(GameScreen.GameSetup);
        }}
        onPlayImmediately={onStartFromWorldSettings ? (worldSettings, playerAvatarData) => {
          onStartFromWorldSettings(worldSettings, playerAvatarData);
        } : undefined}
        notify={notify}
      />
    </div>
  );
};

export default ImportExportScreen;