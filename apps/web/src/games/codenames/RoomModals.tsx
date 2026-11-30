import { useEffect, useState } from 'react';

import type { CodenamesDispute } from '@tabletop/game-codenames/core';

import { teamLabelRu } from './lobby';
import type { RoomJournalItem } from './lobby';

interface RulesModalProps {
  onClose: () => void;
}

export function RulesModal({ onClose }: RulesModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-rules-modal ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label="Правила Codenames"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Правила Codenames (Casual &amp; Advanced)</strong>
            <span>Спецификация комнаты</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        <div className="demo-rules-body">
          <h3>1. Цель, поле и слоты</h3>
          <ul>
            <li><strong>Цель:</strong> первыми открыть все слова своего цвета, избегая белых (нейтральных) и не открыв чёрное слово (мгновенный проигрыш).</li>
            <li><strong>Раскладка 25 карт:</strong> <strong>10 слов</strong> у начинающей команды, <strong>9</strong> у второй, <strong>5 белых</strong>, <strong>1 чёрное</strong>.</li>
            <li><strong>Слот капитана:</strong> в каждой команде ровно 1 капитан. Нельзя занять занятый слот капитана, пока текущий капитан не освободит его.</li>
          </ul>

          <h3>2. Таймеры и правка шифра</h3>
          <ul>
            <li><strong>По умолчанию:</strong> первый ход первого капитана — <code>120с</code>, далее у капитанов — <code>60с</code>; у отгадывающих — <code>60с</code> + <code>+15с</code> без потолка за своё слово. Есть режим «Без таймера» и пауза у Хоста.</li>
            <li><strong>Если время капитана вышло:</strong> запускается таймер отгадывающих, но открывать карты нельзя до отправки шифра.</li>
            <li><strong>Правка опечатки:</strong> капитан может исправить свой шифр <strong>1 раз за первые 10 секунд</strong> до открытия первой карты (без сброса таймера). Хост может править только последний шифр каждой из команд.</li>
          </ul>

          <h3>3. Общие запреты и Casual vs Advanced</h3>
          <ul>
            <li>Формат строго <code>слово пробел число</code> (слово 1–28 символов без спама одинаковыми буквами подряд, число от <code>0</code> до оставшихся слов команды). Нельзя повторять ещё закрытые слова со стола, цифры в слове, искажения (кроме ударения: <em>замОк</em>), тех. уловки и транслит (английский разрешён).</li>
          </ul>
          <table className="demo-rules-table">
            <thead>
              <tr>
                <th>Критерий</th>
                <th>Casual</th>
                <th>Advanced</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Однокоренные / созвучия</td>
                <td>Запрещены однокоренные, переводы и прямые созвучия (допустимы по смыслу: <em>борт–порт</em>).</td>
                <td>То же + этимологически однокоренные (<em>одуванчик–дуть</em>).</td>
              </tr>
              <tr>
                <td>Существование слова</td>
                <td>Запрещены слова с &lt; 100 000 результатов в поиске.</td>
                <td>Только слова из академических словарей (Кузнецов, РАН, Ожегов).</td>
              </tr>
              <tr>
                <td>Сленг и дефисы</td>
                <td>Дефисы разрешены (<em>рыба-луна</em>), цифры запрещены.</td>
                <td>Запрещены сленг, аббревиатуры, цифры, дефисы и многословность.</td>
              </tr>
            </tbody>
          </table>

          <h3>4. Споры и штрафной ход</h3>
          <ul>
            <li>Кнопка <strong>«Оспорить»</strong> отправляет жалобу <strong>только Хосту</strong>, ставит таймер на паузу и блокирует ход игры до решения Хоста.</li>
            <li>У Хоста есть <strong>30 секунд</strong> на решение — если решение не принято, жалоба отклоняется автоматически и игра продолжается.</li>
            <li>При подтверждении нарушения команда пропускает ход, а капитан соперника открывает <strong>1 бонусное слово строго своего цвета</strong> (без бонуса ко времени). Срок давности — 1 полный круг (2 хода).</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

interface JournalModalProps {
  entries: RoomJournalItem[];
  onClose: () => void;
}

export function JournalModal({ entries, onClose }: JournalModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-admin-panel ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label="Журнал партии"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Журнал партии</strong>
            <span>Только ключевые события, споры и действия хоста</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>
        <div className="demo-journal-list">
          {entries.length === 0 ? (
            <span className="demo-modal__hint">Событий пока нет.</span>
          ) : (
            entries.map((entry) => (
              <div className="demo-journal-row" key={entry.id}>
                <time>{new Date(entry.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                <span>{entry.text}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

interface DisputesModalProps {
  activeDispute: CodenamesDispute | null;
  disputes: CodenamesDispute[];
  onResolve: (disputeId: number, uphold: boolean) => void;
  onClose: () => void;
}

export function DisputesModal({ activeDispute, disputes, onResolve, onClose }: DisputesModalProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!activeDispute) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [activeDispute]);

  const ordered = [...disputes].reverse();

  return (
    <div className="demo-modal-backdrop" onClick={onClose}>
      <div
        className="demo-modal demo-disputes-modal ui-surface"
        role="dialog"
        aria-modal="true"
        aria-label="Спор по шифру (Хост)"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="demo-modal__header">
          <div>
            <strong>Рассмотрение спора</strong>
            <span>Пауза до решения Хоста · автоотклонение через 30с</span>
          </div>
          <button className="demo-modal__close" type="button" onClick={onClose} aria-label="Закрыть" autoFocus>×</button>
        </header>

        <div className="demo-disputes-list">
          {ordered.length === 0 ? (
            <span className="demo-modal__hint">Споров пока нет.</span>
          ) : (
            ordered.map((dispute) => {
              const secLeft = dispute.status === 'pending'
                ? Math.max(0, Math.ceil((dispute.expiresAt - now) / 1000))
                : 0;

              return (
                <article className={`demo-dispute-card is-${dispute.status}`} key={dispute.id}>
                  <div className="demo-dispute-card__top">
                    <div className="demo-dispute-card__clue">
                      <span className={`demo-dispute-dot demo-dispute-dot--${dispute.clueTeam}`} aria-hidden="true" />
                      <strong>«{dispute.clueWord.toUpperCase()} {dispute.clueCount}»</strong>
                      <span className="demo-dispute-card__team">{teamLabelRu(dispute.clueTeam)}</span>
                    </div>
                    {dispute.status === 'pending' ? (
                      <span className="demo-dispute-timer" aria-label={`Осталось ${secLeft} секунд`}>
                        {secLeft}с
                      </span>
                    ) : (
                      <span className="demo-dispute-status">
                        {dispute.status === 'upheld'
                          ? 'Штраф'
                          : dispute.status === 'rejected'
                            ? 'Отклонён'
                            : 'Истёк'}
                      </span>
                    )}
                  </div>
                  <div className="demo-dispute-card__meta">Жалоба от: {dispute.filedByLabel}</div>
                  {dispute.reason && <p className="demo-dispute-card__reason">{dispute.reason}</p>}
                  {dispute.status === 'pending' && (
                    <div className="demo-admin-grid">
                      <button
                        className="demo-modal__action demo-modal__action--danger"
                        type="button"
                        onClick={() => onResolve(dispute.id, true)}
                      >
                        Нарушение (штраф)
                      </button>
                      <button
                        className="demo-modal__action ui-button"
                        type="button"
                        onClick={() => onResolve(dispute.id, false)}
                      >
                        Отклонить
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
