# TRADESIS

Nowa wersja projektu budowana od zera.

**Podział „Manticore vs Tiphos” w całym workspace:** zobacz [`../PROJECTS.md`](../PROJECTS.md) w katalogu głównym repozytorium.

## Cel
- Trzymamy tutaj nową architekturę i nową implementację.
- Stare MVP pozostaje w tym samym workspace jako referencja logiki biznesowej.

## Referencja do starego MVP (read-only source of truth)
- `../backend`
- `../frontend`
- `../installer`
- `../launch_deepview.py`

## Zasada pracy
1. Najpierw wyciągamy i opisujemy domenę (metryki, symulatory, import danych).
2. Potem implementujemy nowy rdzeń domenowy.
3. Dopiero na końcu podpinamy nowe API i nowy frontend.

## Proponowany start struktury
- `TRADESIS/docs` - architektura, ADR-y, roadmapa
- `TRADESIS/apps` - aplikacje (np. web, api)
- `TRADESIS/packages` - współdzielona domena/typy
- `TRADESIS/scripts` - automatyzacja lokalna

