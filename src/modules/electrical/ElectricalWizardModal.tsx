import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ShieldCheck, Sparkles, X, Zap } from 'lucide-react';
import {
  CableCoresMode,
  DinVendor,
  EarthingSystem,
  SupplyType,
  WizardConsumers,
  WizardInput,
  WizardObjectType,
} from './types';
import {
  createHouse3PhaseWizardInput,
  createOldFundWizardInput,
  DEFAULT_WIZARD_INPUT,
  generatePanelFromWizard,
} from './wizardGenerator';

interface ElectricalWizardModalProps {
  open: boolean;
  initialInput: WizardInput;
  onApply: (input: WizardInput) => void;
  onClose: () => void;
}

const OBJECT_OPTIONS: { id: WizardObjectType; label: string }[] = [
  { id: 'apt-1', label: '1-к квартира' },
  { id: 'apt-2', label: '2-к квартира' },
  { id: 'apt-3', label: '3-к квартира' },
  { id: 'house', label: 'Частный дом' },
  { id: 'garage', label: 'Гараж / Мастерская' },
];

const CONSUMER_ITEMS: { key: keyof WizardConsumers; label: string; hint: string }[] = [
  { key: 'lighting', label: 'Освещение (1.5 мм² / 10А)', hint: '1–2 независимые группы света' },
  { key: 'roomsSockets', label: 'Розетки комнат (2.5 мм² / 16А)', hint: 'Зал, спальня, детская' },
  { key: 'kitchenSockets', label: 'Розетки кухни (фартук)', hint: 'Чайник, микроволновка, тостер' },
  { key: 'cooktop', label: 'Варочная панель / Плита', hint: 'Отдельная силовая линия 4–6 мм² или 380В' },
  { key: 'oven', label: 'Духовой шкаф', hint: 'Отдельная линия 2.5 мм² / C16' },
  { key: 'washer', label: 'Стиральная машина (УЗО 10 мА)', hint: 'Влажная зона — повышенная защита' },
  { key: 'dishwasher', label: 'Посудомоечная машина', hint: 'Линия под УЗО 30 мА' },
  { key: 'boiler', label: 'Бойлер / Водонагреватель (10 мА)', hint: 'Отдельный дифавтомат 10 мА' },
  { key: 'warmFloor', label: 'Тёплый пол', hint: 'Под защитой УЗО 30 мА' },
  { key: 'ac', label: 'Кондиционер', hint: 'Отдельная линия 2.5 мм²' },
  {
    key: 'fridgeRouterNonDisc',
    label: 'Холодильник + Роутер (неотключаемые)',
    hint: 'Остаются включены в отпуске',
  },
  {
    key: 'masterSwitch',
    label: 'Мастер-выключатель (ВН 63А)',
    hint: 'Гасит всё одним щелчком при выходе',
  },
  { key: 'garagePower', label: 'Гараж / Станок / Насос', hint: 'Силовая группа' },
  { key: 'outdoorSocket', label: 'Уличные розетки (дифавтомат)', hint: 'Независимая защита от сырости' },
];

export const ElectricalWizardModal: React.FC<ElectricalWizardModalProps> = ({
  open,
  initialInput,
  onApply,
  onClose,
}) => {
  const [draft, setDraft] = useState<WizardInput>(initialInput);

  const preview = useMemo(() => generatePanelFromWizard(draft), [draft]);

  if (!open) return null;

  const setSupply = (supplyType: SupplyType) => {
    setDraft((d) => ({
      ...d,
      supplyType,
      incomingBreakerA: supplyType === '3p-400' ? 25 : 40,
      earthing: supplyType === '3p-400' && d.earthing === 'tn-c' ? 'tn-c-s' : d.earthing,
    }));
  };

  const setEarthing = (earthing: EarthingSystem) => {
    setDraft((d) => ({
      ...d,
      earthing,
      cableCoresMode:
        earthing === 'tn-c'
          ? d.cableCoresMode === '3-wire'
            ? '3-wire-future-pe'
            : d.cableCoresMode
          : '3-wire',
      incomingBreakerA: earthing === 'tn-c' && d.incomingBreakerA > 32 ? 32 : d.incomingBreakerA,
    }));
  };

  const toggleConsumer = (key: keyof WizardConsumers) => {
    setDraft((d) => ({
      ...d,
      consumers: { ...d.consumers, [key]: !d.consumers[key] },
    }));
  };

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card elec-wizard-modal"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <Sparkles size={18} style={{ color: '#f59e0b' }} />
            <h2>Мастер щитка — безопасная автосборка по ПУЭ</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть">
            <X size={16} />
          </button>
        </div>

        <div className="elec-wizard-body">
          {/* Quick Scenario Presets */}
          <div className="elec-preset-bar">
            <span>Быстрые сценарии:</span>
            <button
              type="button"
              className="cam-btn"
              onClick={() => setDraft(DEFAULT_WIZARD_INPUT)}
            >
              2-к новостройка (230В, TN-C-S)
            </button>
            <button
              type="button"
              className="cam-btn"
              onClick={() => setDraft(createOldFundWizardInput())}
            >
              Старый фонд (2 провода L+N, без PE)
            </button>
            <button
              type="button"
              className="cam-btn"
              onClick={() => setDraft(createHouse3PhaseWizardInput())}
            >
              Частный дом (380В, 15 кВт)
            </button>
          </div>

          <div className="elec-wizard-grid">
            {/* Step 1: Object & Input */}
            <div className="elec-wizard-section">
              <h3>1. Объект, ввод и заземление</h3>

              <div className="field">
                <label>Тип объекта</label>
                <div className="elec-chip-group">
                  {OBJECT_OPTIONS.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className={`elec-chip ${draft.objectType === o.id ? 'active' : ''}`}
                      onClick={() => setDraft((d) => ({ ...d, objectType: o.id }))}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label>Ввод питания</label>
                <div className="segmented full">
                  <button
                    type="button"
                    className={`seg-btn ${draft.supplyType === '1p-230' ? 'active' : ''}`}
                    onClick={() => setSupply('1p-230')}
                  >
                    1 фаза — 230В (квартира)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${draft.supplyType === '3p-400' ? 'active' : ''}`}
                    onClick={() => setSupply('3p-400')}
                  >
                    3 фазы — 380В (15+ кВт)
                  </button>
                </div>
              </div>

              <div className="field">
                <label>Система заземления</label>
                <div className="segmented full">
                  <button
                    type="button"
                    className={`seg-btn ${draft.earthing === 'tn-c-s' ? 'active' : ''}`}
                    onClick={() => setEarthing('tn-c-s')}
                  >
                    TN-C-S (есть PE)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${draft.earthing === 'tn-c' ? 'active' : ''}`}
                    onClick={() => setEarthing('tn-c')}
                  >
                    TN-C (2 провода, старый фонд)
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${draft.earthing === 'tt' ? 'active' : ''}`}
                    onClick={() => setEarthing('tt')}
                  >
                    TT (свой контур)
                  </button>
                </div>
              </div>

              {draft.earthing === 'tn-c' && (
                <div className="elec-tnc-box">
                  <div className="elec-tnc-head">
                    <AlertTriangle size={15} />
                    <strong>Режим 2-проводного старого фонда (только L + N, без PE)</strong>
                  </div>
                  <p>
                    УЗО 30/10 мА работает и без земли (срабатывает за 20–40 мс при утечке).
                    Самодельное «зануление» перемычкой N→PE и подключение к трубам категорически
                    запрещены!
                  </p>
                  <div className="segmented full">
                    {(
                      [
                        ['2-wire', '2-жильный кабель (L + N)'],
                        ['3-wire-future-pe', '3-жильный «на вырост» (PE изолирован)'],
                      ] as [CableCoresMode, string][]
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={`seg-btn ${draft.cableCoresMode === id ? 'active' : ''}`}
                        onClick={() => setDraft((d) => ({ ...d, cableCoresMode: id }))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="elec-row-2">
                <div className="field">
                  <label>Номинал вводного автомата</label>
                  <div className="elec-chip-group">
                    {(draft.supplyType === '3p-400' ? [25, 32] : [25, 32, 40, 50]).map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`elec-chip ${draft.incomingBreakerA === a ? 'active' : ''}`}
                        onClick={() => setDraft((d) => ({ ...d, incomingBreakerA: a }))}
                      >
                        {a}А
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label>Предпочитаемый бренд</label>
                  <select
                    className="text-input"
                    value={draft.vendor}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, vendor: e.target.value as DinVendor }))
                    }
                  >
                    <option value="IEK">IEK (доступный стандарт)</option>
                    <option value="EKF">EKF</option>
                    <option value="DEKraft">DEKraft</option>
                    <option value="CHINT">CHINT</option>
                    <option value="Systeme Electric">Systeme Electric</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Step 2: Consumers Checklist */}
            <div className="elec-wizard-section">
              <h3>2. Какие потребители будут в щите</h3>
              <div className="elec-consumers-list">
                {CONSUMER_ITEMS.map((item) => (
                  <label key={item.key} className="elec-consumer-row">
                    <input
                      type="checkbox"
                      checked={draft.consumers[item.key]}
                      onChange={() => toggleConsumer(item.key)}
                    />
                    <div>
                      <strong>{item.label}</strong>
                      <span>{item.hint}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Live Preview Summary */}
          <div className="elec-wizard-preview">
            <ShieldCheck size={18} style={{ color: '#10b981', flexShrink: 0 }} />
            <div className="elec-wizard-preview-text">
              <strong>
                Будет собран щит: корпус {preview.enclosure.totalModules}М (
                {preview.enclosure.railsCount}×{preview.enclosure.modulesPerRail}М),{' '}
                {preview.modules.length} аппаратов, проводка щита ПуГВ{' '}
                {preview.enclosure.internalWireMm2} мм²
              </strong>
              <span>
                <CheckCircle2 size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                0 ошибок ПУЭ «Анти-авось» · РКН от обрыва нуля · раздельные шины N · пояснения к
                каждому модулю
              </span>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <span className="hint-line">
            <Zap size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
            После сборки вы сможете свободно редактировать любой автомат в 2D.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="tool-btn" onClick={onClose}>
              Отмена
            </button>
            <button
              type="button"
              className="tool-btn primary"
              onClick={() => {
                onApply(draft);
                onClose();
              }}
            >
              <Sparkles size={14} />
              Собрать безопасный щит
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
