---
data: 2026-12-04
tipo: animação procedural
status: em validação
---

# Animação fluida do zumbi

## Diagnóstico
O vagueio mudava o heading em 90 graus no mesmo quadro. A perseguição tinha duas correções lineares de heading. A passada seguia relógios de caminhada/alerta, não a distância. A subida já possui trajetória física de 650 ms, com fases vertical/horizontal validadas.

## Alterações
- Menor arco e amortecimento exponencial, com 3,2/s no vagueio e 6,5/s na perseguição.
- Cabeça lidera o corpo, limitada a 55 graus, e acompanha altura do alvo. Inclinação lateral de até 6 graus; pivô superior conserva braços, casaco e mochila conectados.
- Rampa de velocidade e redução nas curvas; fase da passada pela distância horizontal real, amplitude amortecida.
- Mantém a trajetória física e canOccupy/canStand. Curva visual com janela de 160 ms, impulso de subida, amortecimento de pouso de 100 ms, visualY compartilhado com world-mob-hit.js. Sem alterar alcance, dano ou regras de navegação.
- Ataque mantém as janelas originais; dano e morte conservam prioridade, sem reiniciar fase de marcha.
- PWA v35 e importmap atualizado.

## Validação
Testes de menor arco, frequência, limites, desaceleração, passada e degraus. A aparência no navegador exige revisão manual antes do merge.
