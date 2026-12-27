---
trigger: always_on
description: Regras obrigatórias de identidade visual e Design System Apple-like do PedeAí
---

# Regras Visuais Obrigatórias — PedeAí Design System

## Paleta Oficial
- Bordô principal (`--color-bordo`): `#702C3B` (identidade principal da área de pedidos e elementos de ação)
- Off-white canvas (`--color-canvas`): `#F7F5F2`
- Branco superfície (`--color-surface`): `#FFFFFF`
- Grafite texto principal (`--color-ink`): `#252525`
- Cinza secundário (`--color-muted`): `#6B6B6B`
- Bordas discretas (`--color-border`): `#E5E3DF`

## Proibições Estritas
- NÃO utilizar gradientes (`linear-gradient`, `radial-gradient`, `bg-gradient-*`).
- NÃO utilizar neon, glow ou estética futurista/"IA genérica".
- NÃO utilizar roxo ou azul tecnológico como identidade de marca.
- NÃO criar cards dentro de cards (usar divisórias `1px solid #E5E3DF`, espaçamento ou tabelas planas).
- NÃO utilizar sombras pesadas.
- NÃO criar dashboards com dezenas de indicadores pequenos ou microinformações desnecessárias.

## Glassmorphism Sutil
Permitido exclusivamente em:
- Modais
- Popovers
- Menus flutuantes / contexto
- Pequenas superfícies sobrepostas da navegação

## Dashboard Inicial do Restaurante (`/app`)
Priorizar apenas 4 blocos claros:
1. Pedidos em andamento
2. Situação operacional do restaurante
3. Resumo financeiro enxuto
4. Economia estimada com comissões de delivery
