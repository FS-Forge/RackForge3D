import React, { useRef, useState } from 'react';
import { Download, PlusCircle, Upload, Wrench, X } from 'lucide-react';
import { buildCustomDevicePorts, CATEGORY_LABELS } from '../data/catalog';
import { useRackStore } from '../store/useRackStore';
import {
  DeviceCategory,
  DeviceTemplate,
  DeviceVisualStyle,
  NetworkLayer,
} from '../types/rack';

interface CustomDeviceModalProps {
  open: boolean;
  onClose: () => void;
}

const CHASSIS_PRESETS = [
  { hex: '#1e242d', name: 'Чёрный графит' },
  { hex: '#e6ebf0', name: 'Светло-серый (RAL 7035)' },
  { hex: '#2b3340', name: 'Тёмно-серый' },
  { hex: '#172554', name: 'Тёмно-синий' },
];

const ACCENT_PRESETS = ['#3b82f6', '#00a3c4', '#10b981', '#f59e0b', '#ef4444', '#a855f7'];

export const CustomDeviceModal: React.FC<CustomDeviceModalProps> = ({ open, onClose }) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const customTemplates = useRackStore((s) => s.customTemplates);
  const saveCustomTemplate = useRackStore((s) => s.saveCustomTemplate);
  const importCustomTemplatesList = useRackStore((s) => s.importCustomTemplatesList);
  const setToast = useRackStore((s) => s.setToast);

  const [name, setName] = useState('Eltex MES2324P (24 PoE + 4 SFP+)');
  const [shortName, setShortName] = useState('MES2324P');
  const [manufacturer, setManufacturer] = useState('Eltex');
  const [category, setCategory] = useState<DeviceCategory>('switches');
  const [formFactor, setFormFactor] = useState<'rack' | 'shelf'>('rack');
  const [uHeight, setUHeight] = useState<number>(1);
  const [widthMm, setWidthMm] = useState<number>(180);
  const [heightMm, setHeightMm] = useState<number>(30);
  const [depthMm, setDepthMm] = useState<number>(280);
  const [powerW, setPowerW] = useState<number>(380);
  const [weightKg, setWeightKg] = useState<number>(3.6);
  const [networkLayer, setNetworkLayer] = useState<'' | NetworkLayer>('L2+');
  const [hasPoe, setHasPoe] = useState<boolean>(true);
  const [poeBudgetW, setPoeBudgetW] = useState<number>(370);
  const [chassisColor, setChassisColor] = useState<string>('#1e242d');
  const [accentColor, setAccentColor] = useState<string>('#3b82f6');

  const [rj45Count, setRj45Count] = useState<number>(24);
  const [rj45Face, setRj45Face] = useState<'front' | 'rear'>('front');
  const [sfpCount, setSfpCount] = useState<number>(4);
  const [lcCount, setLcCount] = useState<number>(0);
  const [hasConsole, setHasConsole] = useState<boolean>(true);
  const [c14Count, setC14Count] = useState<number>(1);
  const [c13Count, setC13Count] = useState<number>(0);
  const [description, setDescription] = useState<string>(
    'Пользовательская модель оборудования, созданная в конструкторе RackForge 3D.'
  );

  if (!open) return null;

  const pickVisualStyle = (): DeviceVisualStyle => {
    if (formFactor === 'shelf') return 'desktop-switch';
    if (category === 'server') return uHeight >= 2 ? 'server-2u' : 'server-1u';
    if (category === 'power') return c13Count > 0 && uHeight === 1 ? 'pdu' : 'ups-2u';
    if (category === 'patching') return lcCount > 0 ? 'odf' : 'patch-panel';
    if (category === 'routers') return 'router';
    if (rj45Count >= 32) return 'switch-48';
    if (rj45Count >= 20) return 'switch-24';
    if (rj45Count >= 12) return 'switch-16';
    return 'switch-8';
  };

  const handleSave = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setToast('Укажите название модели');
      return;
    }

    const ports = buildCustomDevicePorts({
      formFactor,
      widthMm,
      uHeight,
      rj45Count,
      rj45Face,
      sfpCount,
      lcCount,
      hasConsole,
      c14Count,
      c13Count,
    });

    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const portsParts: string[] = [];
    if (rj45Count > 0) portsParts.push(`${rj45Count} × RJ-45 (${rj45Face === 'front' ? 'фронт' : 'тыл'})`);
    if (sfpCount > 0) portsParts.push(`${sfpCount} × SFP/SFP+`);
    if (lcCount > 0) portsParts.push(`${lcCount} × LC Duplex`);
    if (hasConsole) portsParts.push('Console');
    if (c13Count > 0) portsParts.push(`${c13Count} × C13`);
    if (c14Count > 0) portsParts.push(`${c14Count} × PSU C14`);

    const tpl: DeviceTemplate = {
      id,
      name: cleanName,
      shortName: shortName.trim() || cleanName.slice(0, 14),
      vendor: 'Своя',
      category,
      networkLayer: networkLayer || undefined,
      hasPoe: category === 'switches' ? hasPoe : undefined,
      poeBudgetW: category === 'switches' && hasPoe ? poeBudgetW : undefined,
      visualStyle: pickVisualStyle(),
      formFactor,
      uHeight: formFactor === 'shelf' ? 1 : Math.max(1, Math.min(6, uHeight)),
      widthMm: formFactor === 'shelf' ? widthMm : undefined,
      heightMm: formFactor === 'shelf' ? heightMm : undefined,
      depthMm: Math.max(40, Math.min(1000, depthMm)),
      powerW: Math.max(0, powerW),
      weightKg: Math.max(0.1, weightKg),
      chassisColor,
      faceplateColor: chassisColor,
      accentColor,
      isCustom: true,
      description: description.trim() || cleanName,
      specs: {
        manufacturer: manufacturer.trim() || 'Пользовательская модель',
        modelCode: shortName.trim() || cleanName,
        formFactorText:
          formFactor === 'shelf'
            ? `Настольное / на полку 1U (${widthMm}×${depthMm}×${heightMm} мм)`
            : `19" ${uHeight}U (глубина ${depthMm} мм)`,
        layer: networkLayer || undefined,
        portsSummary: portsParts.join(' + ') || 'Без портов',
        poeBudget: category === 'switches' && hasPoe && poeBudgetW > 0 ? `${poeBudgetW} Вт` : undefined,
        powerSupply: c14Count === 2 ? '2 × AC 100–240 В (резерв)' : c14Count === 1 ? 'AC 100–240 В' : 'Пассивное / внешнее',
        maxPowerW: `${powerW} Вт`,
        dimensionsMm:
          formFactor === 'shelf'
            ? `${widthMm} × ${depthMm} × ${heightMm} мм`
            : `442 × ${depthMm} × ${Math.round(uHeight * 44.45)} мм`,
        weightText: `${weightKg} кг`,
        cooling: powerW > 40 ? 'Активное' : 'Пассивное',
        operatingTemp: '0°C … +45°C',
      },
      ports,
    };

    saveCustomTemplate(tpl);
    onClose();
  };

  const handleExportLib = () => {
    if (customTemplates.length === 0) {
      setToast('В библиотеке пока нет пользовательских моделей');
      return;
    }
    const blob = new Blob([JSON.stringify(customTemplates, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RackForge3D_CustomModels_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setToast(`Библиотека (${customTemplates.length} мод.) сохранена в JSON`);
  };

  const handleImportLib = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed)) throw new Error('bad format');
        importCustomTemplatesList(parsed as DeviceTemplate[]);
      } catch {
        setToast('Некорректный JSON-файл библиотеки моделей');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="update-modal-backdrop" onClick={onClose}>
      <div className="custom-dev-modal" onClick={(e) => e.stopPropagation()}>
        <div className="update-modal-header">
          <div className="update-modal-title">
            <Wrench size={16} />
            <span>Конструктор своего оборудования</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={15} />
          </button>
        </div>

        <div className="custom-dev-body">
          <div className="batch-grid-2">
            <div className="field">
              <label>Полное название модели</label>
              <input
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Краткая метка на корпусе</label>
              <input
                type="text"
                className="text-input"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
              />
            </div>
          </div>

          <div className="batch-grid-3">
            <div className="field">
              <label>Производитель (для ТТХ)</label>
              <input
                type="text"
                className="text-input"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Категория в каталоге</label>
              <select
                className="text-input"
                value={category}
                onChange={(e) => setCategory(e.target.value as DeviceCategory)}
              >
                {(Object.keys(CATEGORY_LABELS) as DeviceCategory[]).map((k) => (
                  <option key={k} value={k}>
                    {CATEGORY_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Форм-фактор</label>
              <div className="segmented full">
                <button
                  type="button"
                  className={`seg-btn ${formFactor === 'rack' ? 'active' : ''}`}
                  onClick={() => setFormFactor('rack')}
                >
                  19" стойка
                </button>
                <button
                  type="button"
                  className={`seg-btn ${formFactor === 'shelf' ? 'active' : ''}`}
                  onClick={() => setFormFactor('shelf')}
                >
                  На полку
                </button>
              </div>
            </div>
          </div>

          <div className="batch-grid-4">
            {formFactor === 'rack' ? (
              <div className="field">
                <label>Высота (U)</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  className="text-input"
                  value={uHeight}
                  onChange={(e) => setUHeight(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                />
              </div>
            ) : (
              <>
                <div className="field">
                  <label>Ширина (мм)</label>
                  <input
                    type="number"
                    min={60}
                    max={400}
                    className="text-input"
                    value={widthMm}
                    onChange={(e) => setWidthMm(Number(e.target.value) || 120)}
                  />
                </div>
                <div className="field">
                  <label>Высота (мм)</label>
                  <input
                    type="number"
                    min={18}
                    max={40}
                    className="text-input"
                    value={heightMm}
                    onChange={(e) => setHeightMm(Number(e.target.value) || 28)}
                  />
                </div>
              </>
            )}
            <div className="field">
              <label>Глубина (мм)</label>
              <input
                type="number"
                min={40}
                max={1000}
                step={10}
                className="text-input"
                value={depthMm}
                onChange={(e) => setDepthMm(Number(e.target.value) || 250)}
              />
            </div>
            <div className="field">
              <label>Мощность (Вт)</label>
              <input
                type="number"
                min={0}
                max={4000}
                className="text-input"
                value={powerW}
                onChange={(e) => setPowerW(Number(e.target.value) || 0)}
              />
            </div>
            <div className="field">
              <label>Вес (кг)</label>
              <input
                type="number"
                min={0.1}
                max={80}
                step={0.1}
                className="text-input"
                value={weightKg}
                onChange={(e) => setWeightKg(Number(e.target.value) || 1)}
              />
            </div>
          </div>

          {(category === 'switches' || category === 'routers') && (
            <div className="batch-grid-3">
              <div className="field">
                <label>Уровень (L1 / L2 / L3)</label>
                <select
                  className="text-input"
                  value={networkLayer}
                  onChange={(e) => setNetworkLayer(e.target.value as '' | NetworkLayer)}
                >
                  <option value="">Не указан</option>
                  <option value="L1">L1 (Неуправляемый)</option>
                  <option value="L2">L2 (Управляемый)</option>
                  <option value="L2+">L2+ (SmartPro)</option>
                  <option value="L3">L3 (Маршрутизация)</option>
                </select>
              </div>
              {category === 'switches' && (
                <>
                  <div className="field">
                    <label>Поддержка PoE</label>
                    <label className="check-row" style={{ marginTop: 6 }}>
                      <input
                        type="checkbox"
                        checked={hasPoe}
                        onChange={(e) => setHasPoe(e.target.checked)}
                      />
                      Коммутатор с PoE
                    </label>
                  </div>
                  {hasPoe && (
                    <div className="field">
                      <label>Бюджет PoE (Вт)</label>
                      <input
                        type="number"
                        min={15}
                        max={2000}
                        className="text-input"
                        value={poeBudgetW}
                        onChange={(e) => setPoeBudgetW(Number(e.target.value) || 0)}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Ports Configurator */}
          <div className="custom-ports-section">
            <div className="custom-section-title">Набор портов и интерфейсов</div>
            <div className="batch-grid-4">
              <div className="field">
                <label>RJ-45 (0–48)</label>
                <input
                  type="number"
                  min={0}
                  max={48}
                  className="text-input"
                  value={rj45Count}
                  onChange={(e) => setRj45Count(Math.max(0, Math.min(48, Number(e.target.value) || 0)))}
                />
              </div>
              <div className="field">
                <label>Сторона RJ-45</label>
                <select
                  className="text-input"
                  value={rj45Face}
                  onChange={(e) => setRj45Face(e.target.value as 'front' | 'rear')}
                >
                  <option value="front">Спереди</option>
                  <option value="rear">Сзади</option>
                </select>
              </div>
              <div className="field">
                <label>SFP / SFP+ (0–16)</label>
                <input
                  type="number"
                  min={0}
                  max={16}
                  className="text-input"
                  value={sfpCount}
                  onChange={(e) => setSfpCount(Math.max(0, Math.min(16, Number(e.target.value) || 0)))}
                />
              </div>
              <div className="field">
                <label>Оптика LC (0–12)</label>
                <input
                  type="number"
                  min={0}
                  max={12}
                  className="text-input"
                  value={lcCount}
                  onChange={(e) => setLcCount(Math.max(0, Math.min(12, Number(e.target.value) || 0)))}
                />
              </div>
            </div>

            <div className="batch-grid-3">
              <div className="field">
                <label>Входы БП C14 (тыл, 0–2)</label>
                <input
                  type="number"
                  min={0}
                  max={2}
                  className="text-input"
                  value={c14Count}
                  onChange={(e) => setC14Count(Math.max(0, Math.min(2, Number(e.target.value) || 0)))}
                />
              </div>
              <div className="field">
                <label>Розетки C13 (0–8)</label>
                <input
                  type="number"
                  min={0}
                  max={8}
                  className="text-input"
                  value={c13Count}
                  onChange={(e) => setC13Count(Math.max(0, Math.min(8, Number(e.target.value) || 0)))}
                />
              </div>
              <div className="field">
                <label>Консоль</label>
                <label className="check-row" style={{ marginTop: 6 }}>
                  <input
                    type="checkbox"
                    checked={hasConsole}
                    onChange={(e) => setHasConsole(e.target.checked)}
                  />
                  Порт Console
                </label>
              </div>
            </div>
          </div>

          <div className="batch-grid-2">
            <div className="field">
              <label>Цвет корпуса</label>
              <div className="rack-color-row">
                <div className="color-swatches">
                  {CHASSIS_PRESETS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`swatch-btn ${chassisColor === c.hex ? 'active' : ''}`}
                      style={{ backgroundColor: c.hex }}
                      title={c.name}
                      onClick={() => setChassisColor(c.hex)}
                    />
                  ))}
                </div>
                <label className="color-picker-btn">
                  <input
                    type="color"
                    value={chassisColor}
                    onChange={(e) => setChassisColor(e.target.value)}
                  />
                  Свой
                </label>
              </div>
            </div>
            <div className="field">
              <label>Цвет акцента</label>
              <div className="color-swatches">
                {ACCENT_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch-btn ${accentColor === hex ? 'active' : ''}`}
                    style={{ backgroundColor: hex }}
                    onClick={() => setAccentColor(hex)}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="field">
            <label>Описание (отображается в паспорте ТТХ)</label>
            <input
              type="text"
              className="text-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="update-modal-footer">
          <div className="update-modal-actions">
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportLib}
            />
            <button
              type="button"
              className="tool-btn"
              onClick={() => fileRef.current?.click()}
              title="Импортировать сохранённую библиотеку пользовательских моделей"
            >
              <Upload size={13} />
              Импорт
            </button>
            <button
              type="button"
              className="tool-btn"
              onClick={handleExportLib}
              title={`Экспортировать свои модели в JSON (${customTemplates.length} шт.)`}
            >
              <Download size={13} />
              Экспорт ({customTemplates.length})
            </button>
          </div>

          <div className="update-modal-actions">
            <button type="button" className="tool-btn" onClick={onClose}>
              Отмена
            </button>
            <button type="button" className="tool-btn primary" onClick={handleSave}>
              <PlusCircle size={14} />
              Добавить в каталог
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
