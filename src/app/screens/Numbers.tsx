/** Números: cuánto se gasta, en qué máquina y cuánto rinde cada litro. */
import { useMemo, useState } from 'react';
import { download, historyCsv } from '../../lib/csv';
import { consumption, dateKey, spent, sums, totals, type MachineTotals, type Sums } from '../../lib/derive';
import { liters, machineName, meter, money, number, plural } from '../../lib/format';
import { METER, type Unit } from '../../lib/meter';
import type { Currency } from '../../lib/types';
import { useApp } from '../context';
import { Bars, Columns, type Mark } from '../parts/charts';
import { useCurrency } from '../parts/editor';
import { Icon } from '../parts/icons';
import { Button, Chip, Empty, Facts, Section } from '../parts/kit';
import { MachineIcon } from '../parts/machine';
import { go } from '../router';

const PERIODS = [['30 días', 30], ['90 días', 90], ['12 meses', 365], ['Todo', null]] as const;
const COIN = { ARS: 'Pesos', USD: 'Dólares' } as const;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 1.250.000 → «1,3 M», 45.000 → «45 mil» */
const compact = (n: number): string => (n >= 1e6 ? `${number(n / 1e6)} M` : n >= 1e4 ? `${number(n / 1e3, 0)} mil` : number(n, 0));

/** Los pesos van redondos; en dólares, los centavos cuentan. */
const perUnit = (n: number, c: Currency): string => money(n < 100 ? Math.round(n * 100) / 100 : Math.round(n), c);

export function NumbersScreen() {
  const { view, profile } = useApp(), usual = useCurrency();
  const [period, setPeriod] = useState(2), [chosen, setCurrency] = useState<Currency | null>(null);
  const days = PERIODS[period]![1], all = [...view.machines, ...view.archived];
  // Otro teléfono puede tener el reloj un poco adelantado.
  const to = Math.max(+view.now, Date.parse(view.events[0]?.occurred_at ?? '') || 0);
  const first = view.events.at(-1), from = days ? to - days * 864e5 : first ? Date.parse(first.occurred_at) - 1 : to;
  const rows = useMemo(() => totals(all, view.events, { from, to }).filter((r) => r.hours || r.liters || r.failures || r.maintenance || r.cost.USD || r.cost.ARS), [view, from, to]);
  // Lo que todavía no tiene máquina también se gastó: va en el total y, aparte, en el gráfico.
  const [total, loose] = useMemo(() => [view.events, view.events.filter((e) => !e.machine_id)].map((l) => sums(l, { from, to })) as [Sums, Sums], [view, from, to]);
  const { cost } = total;
  const both = cost.ARS > 0 && cost.USD > 0, currency = chosen && cost[chosen] ? chosen : cost[usual] ? usual : cost.ARS ? 'ARS' : 'USD';

  const byMonth = useMemo(() => {
    if (days !== null && days < 60) return [];
    // Solo meses enteros (más el actual), y no más de doce: un mes cortado parecería barato.
    const map = new Map<string, number>(), out: Mark[] = [], end = new Date(to), begin = new Date(from);
    for (const e of view.events) if (spent(e) && e.currency === currency) { const k = dateKey(new Date(e.occurred_at)).slice(0, 7); map.set(k, (map.get(k) ?? 0) + spent(e)); }
    const first = new Date(begin.getFullYear(), begin.getMonth() + (days === null ? 0 : 1), 1), oldest = new Date(end.getFullYear(), end.getMonth() - 11, 1);
    for (const d = first > oldest ? first : oldest; +d <= to; d.setMonth(d.getMonth() + 1)) {
      const k = dateKey(d).slice(0, 7);
      out.push({ key: k, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, value: map.get(k) ?? 0 });
    }
    return out.length > 1 ? out : [];
  }, [view, currency, from, to, days]);
  const table = [...rows].sort((a, b) => b.cost[currency] - a.cost[currency] || b.hours - a.hours);
  const byMachine: Mark[] = table.filter((r) => r.cost[currency] > 0).map((r) => ({ key: r.machine.id, label: machineName(r.machine), value: r.cost[currency], icon: <MachineIcon category={r.machine.category} /> }));
  if (loose.cost[currency] > 0) byMachine.push({ key: '', label: 'Sin máquina', value: loose.cost[currency], icon: <Icon name="flag" /> });

  if (!view.events.some((e) => e.type !== 'registro')) return <><header className="head"><h1>Números</h1></header><Empty icon="chart" title="Los números salen solos"><p>A medida que anotes combustible, horas y arreglos, acá ves cuánto cuesta y cuánto rinde cada máquina.</p><Button onClick={() => go('')}>Registrar algo</Button></Empty></>;

  const name = PERIODS[period]![0], coin = COIN[currency].toLowerCase(), tables = (['h', 'km'] as const).map((unit) => <UnitTable key={unit} unit={unit} rows={table.filter((r) => r.unit === unit)} currency={currency} least={byMachine.length > 1 ? 1 : 0} />);
  // Horas y kilómetros no se suman: si el campo tiene de los dos, se ven los dos.
  const used = (unit: Unit) => rows.reduce((a, r) => (r.unit === unit ? a + r.hours : a), 0), h = used('h'), km = used('km');
  const use: [string, ...string[]] = h && km ? ['Horas y km', meter(h, 'h'), meter(km, 'km')] : km ? [METER.km.worked, meter(km, 'km')] : [METER.h.worked, meter(h, 'h')];
  return (
    <>
      <header className="head"><h1>Números</h1><Button kind="soft" icon="download" onClick={() => download(`mechagro-${profile.org.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-${dateKey(view.now)}.csv`, historyCsv(view))}>Excel</Button></header>
      <div className="seg wide" role="group" aria-label="Período">{PERIODS.map(([name], i) => <Chip key={name} on={i === period} onClick={() => setPeriod(i)}>{name}</Chip>)}</div>
      <section className="card hero total night">
        <h2>Gastado en {days ? name : 'total'}</h2>
        <p className="hero-n">{(cost.ARS > 0 || !cost.USD) && <b>{money(cost.ARS, 'ARS')}</b>}{cost.USD > 0 && <b>{money(cost.USD, 'USD')}</b>}</p>
        <Facts list={[[rows.some((r) => r.unit === 'km' && r.liters > 0) ? 'Combustible' : 'Gasoil', liters(total.liters)], use, ['Fallas', number(total.failures, 0)]]} />
      </section>
      {!rows.length && !cost.ARS && !cost.USD && <p className="mu">No hay gastos, combustible, horas ni fallas {days ? `en los últimos ${name}` : 'todavía'}.</p>}
      {(rows.length > 0 || cost[currency] > 0) && <Section title="En detalle" action={both && <div className="seg" role="group" aria-label="Moneda">{(['ARS', 'USD'] as const).map((c) => <Chip key={c} on={c === currency} onClick={() => setCurrency(c)}>{COIN[c]}</Chip>)}</div>}>
        {(byMachine.length > 1 || loose.cost[currency] > 0) && <Bars title={`Gasto por máquina, en ${coin}`} marks={byMachine} format={(n) => money(n, currency)} onPick={(id) => go(id ? `maquinas/${id}` : 'atender')} />}
        {byMonth.some((m) => m.value > 0) && <Columns title={`Gasto por mes, en ${coin}`} marks={byMonth} format={(n) => money(n, currency)} compact={compact} />}
        {tables}
      </Section>}
    </>
  );
}

/** Lo que rinde cada una. Las camionetas van aparte: su costo es por kilómetro y su consumo, cada 100. */
function UnitTable({ unit, rows, currency, least }: { unit: Unit; rows: MachineTotals[]; currency: Currency; least: number }) {
  const { enough } = METER[unit], km = unit === 'km';
  // Solo las columnas que dicen algo. En el teléfono entran tres: los litros y las fallas que queden afuera van debajo del nombre, y el gasto ya está en las barras.
  const cells: [string, (r: MachineTotals) => string | false][] = [
    [km ? 'Costo/km' : 'Costo/hora', (r) => r.hours >= enough && r.cost[currency] > 0 && perUnit(r.cost[currency] / r.hours, currency)],
    [km ? 'L/100 km' : 'L/hora', (r) => { const rate = consumption(r); return rate != null && number(rate); }],
    [km ? 'Km' : 'Horas', (r) => r.hours > 0 && number(r.hours)], [km ? 'Litros' : 'Gasoil', (r) => r.liters > 0 && liters(r.liters)],
    ['Pesos', (r) => r.cost.ARS > 0 && money(r.cost.ARS, 'ARS')], ['Dólares', (r) => r.cost.USD > 0 && money(r.cost.USD, 'USD')], ['Fallas', (r) => r.failures > 0 && number(r.failures, 0)],
  ];
  const columns = cells.filter(([, show]) => rows.some(show)), far = (k: string) => columns.findIndex(([name]) => name === k) > 2;
  if (columns.length <= least) return null;
  return (
    <div className="card table"><h2>{!km ? 'Máquina por máquina' : rows.length > 1 ? 'Camionetas' : 'Camioneta'}</h2>
      <table>
        <thead><tr><th scope="col">{km ? 'Camioneta' : 'Máquina'}</th>{columns.map(([k]) => <th key={k} scope="col" className={far(k) ? 'far' : undefined}>{k}</th>)}</tr></thead>
        <tbody>{rows.map((r) => {
          const below = [far(km ? 'Litros' : 'Gasoil') && r.liters > 0 && liters(r.liters), far('Fallas') && r.failures > 0 && plural(r.failures, 'falla')].filter(Boolean);
          return (
            <tr key={r.machine.id}><th scope="row"><a href={`#/maquinas/${r.machine.id}`}>{machineName(r.machine)}</a><small className="near">{below.map((t, i) => <span key={i}>{i > 0 && <i> · </i>}{t}</span>)}</small></th>
              {columns.map(([k, show]) => <td key={k} className={far(k) ? 'far' : undefined}>{show(r) || '–'}</td>)}</tr>);
        })}</tbody>
      </table>
      <p className="mu small">Solo cuenta lo que se anotó. {km ? 'El consumo y el costo por kilómetro aparecen cuando anduvo al menos' : 'Los litros y el costo por hora aparecen cuando la máquina tiene al menos'} {number(enough)} {km ? 'km' : 'horas'} en el período. Pesos y dólares van siempre por separado.</p>
    </div>
  );
}
