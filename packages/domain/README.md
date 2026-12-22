# @iuno/domain

Pure, deterministic financial rules for Iuno. The package has no database,
network, framework, or environment dependencies.

## Numeric conventions

- Money is an integer `bigint` in the currency's configured minor unit. For
  IDR, one unit can represent one rupiah.
- Unit prices use millionths of a minor unit (8 decimals of a rupiah), because
  fund NAVs carry more than 2 decimals. The recorded gross amount, not
  units × price, is the source of cost basis.
- Quantities use fixed-point micro-units (`1_000_000n` = one instrument unit).
- Rates and analytics outputs are decimal ratios (`0.1` = 10%) and are not
  money values.
- Timestamps must contain an explicit UTC offset and are compared as instants.

## Modules

- `decimal`: exact conversion between decimal strings and fixed-point `bigint`.
  Accepts the zero padding PostgreSQL adds to `NUMERIC` and rejects precision
  that would be lost.
- `portfolio`: chronological FIFO lots, open cost basis, and realized P/L.
- `analytics`: cash-flow-adjusted time-weighted return, CAGR, annualized
  volatility, max drawdown, allocation, and concentration.
- `gates`: stale snapshot and emergency-fund/cash-buffer hard constraints.

Each public function validates its input and never reads the system clock.
Callers must provide the evaluation timestamp explicitly so results can be
reconstructed from a point-in-time snapshot.
