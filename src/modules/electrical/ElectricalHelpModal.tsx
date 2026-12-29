import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BookOpen,
  Cable,
  HelpCircle,
  Keyboard,
  Layers,
  Move,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { TourStep } from '../../components/HelpGuideModal';

interface ElectricalHelpModalProps {
  open: boolean;
  onClose: () => void;
  onStartTour: () => void;
}

const ELEC_GUIDE_CARDS = [
  {
    icon: Sparkles,
    title: '1. Мастер щитка и старый фонд',
    text: 'Кнопка «Мастер» собирает безопасный щит по ПУЭ-7 под 1Ф 230В, 3Ф 380В или 2-проводный старый фонд (TN-C без PE с обязательным УЗО 30/10 мА и опцией «3 жилы на вырост»).',
  },
  {
    icon: Move,
    title: '2. Перетаскивание на DIN-рейки и заглушки',
    text: 'Перетаскивайте аппараты из каталога мышью прямо на DIN-рейки в 3D или 2D — модули можно ставить в разрыв друг от друга. Уже установленный автомат в 3D двигается зажатием ЛКМ за корпус. Пустые слоты закрывайте элементом «Заглушка 1M/2M».',
  },
  {
    icon: Layers,
    title: '3. Тумблеры, кнопка «T» на УЗО и трассировка цепи',
    text: '1×ЛКМ по тумблеру включает/отключает аппарат, 1×ЛКМ по жёлтой кнопке «T» проверяет расцепление УЗО/АВДТ (работает только под напряжением). 2×ЛКМ по корпусу выделяет автомат и подсвечивает прямую цепочку («↓ Питает» / «↑ Питается»).',
  },
  {
    icon: Cable,
    title: '4. Плоские кабели, сальники и трассировка ПуГВ',
    text: 'Сверху и снизу расположены 2 шахматных ряда кабельных вводов. Клик по серой заглушке вставляет плоский ВВГнг в разрезе и открывает перетаскиваемое окно нагрузок. В режиме «Трассировка ПуГВ» кликабельны клеммы автоматов, каждая жила на срезе кабеля и все винты нижних шин N и PE. Автоцвет по ГОСТ и блок КЗ.',
  },
  {
    icon: Activity,
    title: '5. Тест-стенд щита и аварии в 1 клик',
    text: 'Включайте приборы на отходящих кабелях или во вкладке «Тест-стенд»: живые токи А, реальные время-токовые кривые B/C/D, перегрев кабеля >70°C при завышенном автомате, а также стресс-тесты КЗ, утечки 30 мА и обрыва нуля 380В (проверка РКН).',
  },
  {
    icon: ShieldCheck,
    title: '6. Аудит ПУЭ, мультищиты и выгрузка (А4 / ГОСТ / .xlsx)',
    text: 'Кнопка «ПУЭ» проверяет кабели, контакты УЗО, разделение нулей, ПуГВ и перекос фаз. В меню «Экспорт» выгружаются наклейки на пластрон 1:1 А4 (шаг 17.5 мм с иконками), однолинейная схема ГОСТ 2.702 (A3 .pdf/.svg/.png) и смета (.xlsx) с формулами.',
  },
];

const ELEC_SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: 'Перетаскивание из каталога → 3D/2D', desc: 'Установить автомат, УЗО или заглушку в любой слот DIN-рейки (включая разрывы)' },
  { keys: 'Удержать ЛКМ (0.22 с) на корпусе (3D)', desc: 'Переместить установленный модуль на любую рейку или в разрыв без случайного срыва' },
  { keys: '1×ЛКМ по тумблеру (в 3D / 2D)', desc: 'Переключить автомат или УЗО (ВКЛ I / ВЫКЛ O)' },
  { keys: '1×ЛКМ по жёлтой кнопке «T»', desc: 'Тест механического расцепления УЗО / АВДТ под напряжением' },
  { keys: '2×ЛКМ по корпусу аппарата (в 3D)', desc: 'Выбрать аппарат в Инспекторе и подсветить прямую цепочку проводов' },
  { keys: 'Клик по серой заглушке ввода (верх/низ)', desc: 'Вставить плоский отходящий кабель ВВГнг и открыть окно нагрузок' },
  { keys: 'Клик по шине N / PE (в 3D)', desc: 'Показать все подключённые к шине провода; в «Трассировке ПуГВ» — клик по винту' },
  { keys: 'Ctrl + S', desc: 'Сохранить проект электрощита в локальную базу' },
  { keys: 'Ctrl + Z / Ctrl + Y', desc: 'Отменить / повторить последнее действие (RU и EN раскладка)' },
  { keys: 'Delete / Backspace', desc: 'Удалить выделенный модуль, заглушку или провод' },
  { keys: 'Esc', desc: 'Отменить перенос, выйти из трассировки ПуГВ или закрыть окно' },
];

export const ELECTRICAL_TOUR_STEPS: TourStep[] = [
  {
    selector: '[data-tour="elec-left-panel"]',
    title: 'Шаг 1 / 8 — Каталог, корпус, мультищиты и провода',
    text: 'Слева находятся каталог аппаратов с миниатюрами (включая Заглушки 1M/2M), настройки корпуса и добавление 2-го щита (ЩР-2), а также вкладка «Провода» с авторазводкой ПуГВ и гребёнок.',
  },
  {
    selector: '[data-tour="elec-mode-tabs"]',
    title: 'Шаг 2 / 8 — 2D, 3D Щит и Трассировка ПуГВ',
    text: 'Переключайтесь между плоской 2D-компоновкой, 3D-видом щита и режимом «Трассировка ПуГВ», где подсвечиваются клеммы автоматов, жилы на срезе плоских кабелей и все винты шин N/PE.',
  },
  {
    selector: '[data-tour="elec-viewport"]',
    title: 'Шаг 3 / 8 — Интерактивная 3D-сцена',
    text: 'Тяните модули из каталога прямо на DIN-рейки (можно ставить в разрыв), двигайте уже установленные аппараты зажатием ЛКМ за корпус, щёлкайте тумблеры и кнопку «T» на УЗО, а кликом по серым заглушкам сверху/снизу добавляйте отходящие кабели.',
  },
  {
    selector: '[data-tour="elec-wizard-btn"]',
    title: 'Шаг 4 / 8 — Мастер щитка по ПУЭ',
    text: 'За 30 секунд собирает безопасный щит под квартиру, частный дом 380В или 2-проводный старый фонд (TN-C без PE) с пояснениями простым языком.',
  },
  {
    selector: '[data-tour="elec-testbench-btn"]',
    title: 'Шаг 5 / 8 — Тест-стенд щита',
    text: 'Включайте бытовые приборы в розетки, наблюдайте живые токи А, нагрев кабеля (>70°C) и срабатывание кривых B/C/D, а также проверяйте КЗ, утечку 30 мА и обрыв нуля 380В.',
  },
  {
    selector: '[data-tour="elec-pue-btn"]',
    title: 'Шаг 6 / 8 — Аудит ПУЭ «Анти-авось»',
    text: 'Проверяет соответствие номинала автомата кабелю, защиту контактов УЗО, разделение нулей, запрет разрыва PE и перекос фаз с конкретными подсказками исправления.',
  },
  {
    selector: '[data-tour="elec-right-panel"]',
    title: 'Шаг 7 / 8 — Инспектор и Тест-стенд',
    text: 'Справа редактируются подпись на пластрон, кабель, группа УЗО, перенос по рейке, отображается цепочка связей («↓ Питает / ↑ Питается») и журнал срабатываний стенда.',
  },
  {
    selector: '[data-tour="elec-help-btn"]',
    title: 'Шаг 8 / 8 — Вот тут всегда можно открыть справку',
    text: 'Если понадобится посмотреть шпаргалку по горячим клавишам, жестам мыши или снова пройти этот экскурс — ищите их здесь по кнопке «?».',
  },
];

export const ElectricalHelpModal: React.FC<ElectricalHelpModalProps> = ({
  open,
  onClose,
  onStartTour,
}) => {
  const [tab, setTab] = useState<'guide' | 'keys'>('guide');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="update-modal-backdrop" onClick={onClose}>
      <div className="help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="update-modal-header">
          <div className="update-modal-title">
            <HelpCircle size={16} />
            <span>Быстрый старт и справка: Электрощиты DIN</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
            <X size={15} />
          </button>
        </div>

        <div className="help-tabs-bar">
          <button
            type="button"
            className={`seg-btn ${tab === 'guide' ? 'active' : ''}`}
            onClick={() => setTab('guide')}
          >
            <BookOpen size={13} />
            Основные приёмы
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'keys' ? 'active' : ''}`}
            onClick={() => setTab('keys')}
          >
            <Keyboard size={13} />
            Горячие клавиши и мышь
          </button>
        </div>

        <div className="help-modal-body">
          {tab === 'guide' ? (
            <div className="help-cards-grid">
              {ELEC_GUIDE_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.title} className="help-card">
                    <div className="help-card-head">
                      <span className="help-card-icon">
                        <Icon size={15} />
                      </span>
                      <strong>{card.title}</strong>
                    </div>
                    <p>{card.text}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="specs-table">
              <tbody>
                {ELEC_SHORTCUTS.map((s) => (
                  <tr key={s.keys}>
                    <th>
                      <kbd className="help-kbd">{s.keys}</kbd>
                    </th>
                    <td>{s.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="update-modal-footer">
          <button
            type="button"
            className="tool-btn primary"
            onClick={() => {
              onClose();
              onStartTour();
            }}
          >
            <Play size={13} />
            Пройти интерактивный тур (8 шагов)
          </button>
          <button type="button" className="tool-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
