// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { Accordion, Tooltip, TooltipProvider, Stepper, Select } from '../src/components/ui';

afterEach(cleanup);

function renderTooltip(content = 'Подсказка') {
  return render(
    <TooltipProvider>
      <Tooltip content={content}>
        <button type="button">Кнопка</button>
      </Tooltip>
    </TooltipProvider>,
  );
}

describe('Tooltip', () => {
  it('показывает подсказку после задержки и скрывает по Escape', async () => {
    renderTooltip();
    const button = screen.getByRole('button', { name: 'Кнопка' });
    fireEvent.mouseEnter(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('Подсказка'));
    expect(button.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('не рендерит tooltip при disabled', () => {
    render(
      <TooltipProvider>
        <Tooltip content="Скрыто" disabled>
          <button type="button">Кнопка</button>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('Stepper', () => {
  it('шагает в границах и поддерживает клавиатуру и ручной ввод', () => {
    const onChange = vi.fn();
    render(<Stepper value={60} onChange={onChange} min={10} max={90} step={5} ariaLabel="Таймер" />);

    fireEvent.click(screen.getByRole('button', { name: 'Таймер: увеличить' }));
    expect(onChange).toHaveBeenLastCalledWith(65);

    onChange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Таймер: уменьшить' }));
    expect(onChange).toHaveBeenLastCalledWith(55);

    onChange.mockClear();
    const input = screen.getByRole('textbox', { name: 'Таймер' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith(55);

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(90);

    onChange.mockClear();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '77' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('не выходит за min и max кнопками', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Stepper value={10} onChange={onChange} min={10} max={20} ariaLabel="Лимит" />);
    expect((screen.getByRole('button', { name: 'Лимит: уменьшить' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<Stepper value={20} onChange={onChange} min={10} max={20} ariaLabel="Лимит" />);
    expect((screen.getByRole('button', { name: 'Лимит: увеличить' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Select', () => {
  const options = [
    { value: 'a', label: 'Альфа' },
    { value: 'b', label: 'Бета', disabled: true },
    { value: 'c', label: 'Гамма' },
  ];

  it('выбирает мышью и закрывает по Escape', () => {
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} options={options} ariaLabel="Режим" />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Режим' }));
    fireEvent.click(screen.getByRole('option', { name: 'Гамма' }));
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('пропускает disabled и поддерживает клавиатуру', () => {
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} options={options} ariaLabel="Режим" />);
    const trigger = screen.getByRole('combobox', { name: 'Режим' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('закрывает по Escape без изменения', () => {
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} options={options} ariaLabel="Режим" />);
    const trigger = screen.getByRole('combobox', { name: 'Режим' });
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('закрывает по клику снаружи без изменения', () => {
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} options={options} ariaLabel="Режим" />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Режим' }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});


describe('Accordion', () => {
  const items = [
    { id: 'a', title: 'Первый', content: <p>Содержимое A</p> },
    { id: 'b', title: 'Второй', badge: 'Бан', badgeTone: 'ban' as const, content: <p>Содержимое B</p> },
  ];

  it('поддерживает single и multiple раскрытие', () => {
    const { rerender } = render(<Accordion items={items} type="single" defaultOpenIds={['a']} />);
    expect(screen.getByRole('button', { name: /Первый/ }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Второй/ }));
    expect(screen.getByRole('button', { name: /Второй/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /Первый/ }).getAttribute('aria-expanded')).toBe('false');

    rerender(<Accordion key="multiple" items={items} type="multiple" />);
    fireEvent.click(screen.getByRole('button', { name: /Первый/ }));
    fireEvent.click(screen.getByRole('button', { name: /Второй/ }));
    expect(screen.getByRole('button', { name: /Первый/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /Второй/ }).getAttribute('aria-expanded')).toBe('true');
  });
});
