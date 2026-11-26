import BaseWidget from './BaseWidget.js';
import { registerWidgetType } from './WidgetRegistry.js';

const MAX_RELAY_EVENTS = 200;

function nodeLabel(id) {
    return ({ 1: 'B', 2: 'G', 3: 'C' })[id] ?? id;
}

class RelayWidget extends BaseWidget {
    constructor(title, idContainerDestino, initialData) {
        super(title, idContainerDestino);
        this.element.classList.add('relay-widget');
        this.element.style.width = '780px';
        this.element.style.height = '620px';
        this.events = [];
        this.selectedKey = '';

        const label = document.createElement('label');
        label.className = 'relay-toolbar';
        label.textContent = 'MENSAGEM ';
        this.messageSelect = document.createElement('select');
        this.messageSelect.setAttribute('aria-label', 'Mensagem da missão 3');
        this.messageSelect.addEventListener('change', () => {
            this.selectedKey = this.messageSelect.value;
            this.renderEvents();
        });
        label.appendChild(this.messageSelect);
        this.summary = document.createElement('p');
        this.summary.className = 'relay-summary';
        this.network = document.createElement('div');
        this.network.className = 'relay-network';
        this.timeline = document.createElement('ol');
        this.timeline.className = 'relay-timeline';
        this.content.append(label, this.summary, this.network, this.timeline);
        this.renderEvents();
        if (initialData) this.update(initialData);
    }

    update(packet) {
        const code = packet?.modeCode;
        if (code !== '0x32' && code !== '0xF4') return;
        const values = packet.values ?? packet;
        const icao = values.ICAO;
        const sequence = values.Sequencia;
        if (![icao, sequence].every(value => Number.isSafeInteger(value) && value >= 0)) return;

        let from;
        let to;
        let complete = false;
        if (code === '0x32') {
            if (![values.De, values.Para].every(
                value => Number.isSafeInteger(value) && value >= 0
            )) return;
            from = values.De;
            to = values.Para;
        } else {
            if (!Number.isSafeInteger(values.Remetente) || values.Remetente < 0) return;
            from = values.Remetente;
            to = 'GS';
            complete = true;
        }

        const event = {
            from: from === 0 ? 'GS' : from,
            to: to === 0 ? 'GS' : to,
            icao,
            sequence,
            visited: Number.isSafeInteger(values.Visitados) && values.Visitados >= 0
                ? values.Visitados : null,
            timestamp: packet.timestamp,
            receivedTimestamp: packet.receivedTimestamp,
            source: packet.serialSource?.target || '',
            code,
            complete,
        };
        event.key = `${event.icao}:${event.sequence}`;
        if (this.events.some(previous =>
            previous.timestamp === event.timestamp &&
            previous.receivedTimestamp === event.receivedTimestamp &&
            previous.source === event.source && previous.key === event.key &&
            previous.from === event.from && previous.to === event.to &&
            previous.visited === event.visited && previous.code === event.code
        )) return;
        super.update(packet);
        this.events.unshift(event);
        this.events.length = Math.min(this.events.length, MAX_RELAY_EVENTS);
        this.renderEvents();
    }

    messageLabel(event) {
        return `ICAO ${event.icao.toString(16).toUpperCase().padStart(6, '0')} \u00b7 sequ\u00eancia ${event.sequence}`;
    }

    renderEvents() {
        const messages = new Map();
        for (const event of this.events) {
            if (!messages.has(event.key)) messages.set(event.key, event);
        }
        if (!messages.has(this.selectedKey)) this.selectedKey = '';
        this.messageSelect.replaceChildren();
        const latest = document.createElement('option');
        latest.value = '';
        latest.textContent = 'Acompanhar \u00faltima mensagem';
        this.messageSelect.appendChild(latest);
        for (const [key, event] of messages) {
            const option = document.createElement('option');
            option.value = key;
            option.textContent = this.messageLabel(event);
            this.messageSelect.appendChild(option);
        }
        this.messageSelect.value = this.selectedKey;
        const key = this.selectedKey || this.events[0]?.key;
        const events = this.events.filter(event => event.key === key);
        this.timeline.replaceChildren();
        if (!events.length) {
            this.summary.textContent = '';
            this.renderNetwork([]);
            return;
        }
        const last = events.find(event => event.complete) || events[0];
        this.summary.textContent = last.complete
            ? `${this.messageLabel(last)} \u00b7 confirma\u00e7\u00e3o recebida pela GS \u00b7 \u00faltimo salto: N\u00f3 ${nodeLabel(last.from)} \u2192 GS`
            : `${this.messageLabel(last)} \u00b7 ${events.length} evento(s) observado(s) \u00b7 ` +
                `\u00faltimo salto: N\u00f3 ${nodeLabel(last.from)} \u2192 N\u00f3 ${nodeLabel(last.to)} \u00b7 Visitados: ${last.visited ?? '--'}`;
        this.renderNetwork(events);
        for (const event of events) {
            const row = document.createElement('li');
            const date = event.timestamp ? new Date(event.timestamp) : null;
            const time = date && Number.isFinite(date.getTime())
                ? date.toLocaleTimeString('pt-BR', { hour12: false }) : '--:--:--';
            const hop = event.complete
                ? `Confirma\u00e7\u00e3o 0xF4 \u00b7 N\u00f3 ${nodeLabel(event.from)} \u2192 GS`
                : `0x32 \u00b7 N\u00f3 ${nodeLabel(event.from)} \u2192 N\u00f3 ${nodeLabel(event.to)} \u00b7 Visitados: ${event.visited ?? '--'}`;
            row.textContent = `${time} \u00b7 ${hop}`;
            this.timeline.appendChild(row);
        }
    }

    renderNetwork(events) {
        let chronological = [...events].reverse();
        const completionIndex = chronological.findIndex(event => event.complete);
        if (completionIndex !== -1) chronological = chronological.slice(0, completionIndex + 1);
        const nodes = new Set(['GS']);
        for (const event of chronological) {
            nodes.add(event.from);
            nodes.add(event.to);
        }
        const ids = [...nodes].sort((first, second) => {
            if (first === 'GS') return -1;
            if (second === 'GS') return 1;
            return first - second;
        });
        const positions = new Map(ids.map((id, index) => {
            if (ids.length === 1) return [id, { x: 320, y: 150 }];
            const angle = -Math.PI / 2 + index * 2 * Math.PI / ids.length;
            return [id, { x: 320 + 220 * Math.cos(angle), y: 150 + 95 * Math.sin(angle) }];
        }));

        const edges = new Map();
        const firstRelay = chronological.find(event => !event.complete);
        if (firstRelay && firstRelay.from !== 'GS') {
            edges.set('GS:init', { from: 'GS', to: firstRelay.from, initiator: true });
        }
        for (const event of chronological) {
            edges.set(`${event.from}:${event.to}`, event);
        }
        const last = chronological.at(-1);
        const paths = [...edges.values()].map(event => {
            const from = positions.get(event.from);
            const to = positions.get(event.to);
            const angle = Math.atan2(to.y - from.y, to.x - from.x);
            const x1 = from.x + 25 * Math.cos(angle), y1 = from.y + 25 * Math.sin(angle);
            const x2 = to.x - 30 * Math.cos(angle), y2 = to.y - 30 * Math.sin(angle);
            const active = event === last;
            const path = event.from === event.to
                ? `M ${from.x - 18} ${from.y - 18} c -65 -70 100 -70 36 0`
                : `M ${x1} ${y1} Q ${(x1 + x2) / 2 - 16 * Math.sin(angle)} ${(y1 + y2) / 2 + 16 * Math.cos(angle)} ${x2} ${y2}`;
            const description = event.initiator
                ? 'GS inicia a mensagem'
                : event.complete
                    ? `Confirma\u00e7\u00e3o recebida: N\u00f3 ${nodeLabel(event.from)} \u2192 GS`
                    : `N\u00f3 ${nodeLabel(event.from)} \u2192 N\u00f3 ${nodeLabel(event.to)}`;
            return `<g class="relay-edge${active ? ' relay-edge-active' : ''}${event.initiator ? ' relay-edge-init' : ''}">
                <path d="${path}" />
                ${event.from === event.to ? '' : `<polygon points="0,0 -10,-5 -10,5" transform="translate(${x2} ${y2}) rotate(${angle * 180 / Math.PI})" />`}
                <title>${description}</title>
            </g>`;
        }).join('');
        const nodesSvg = ids.map(id => {
            const { x, y } = positions.get(id);
            const label = id === 'GS' ? 'GS' : `N\u00f3 ${nodeLabel(id)}`;
            const active = last && (last.complete ? id === 'GS' : id === last.to);
            return `<g class="relay-node${active ? ' relay-node-active' : ''}${id === 'GS' ? ' relay-node-gs' : ''}">
                <circle cx="${x}" cy="${y}" r="23" />
                <text x="${x}" y="${y + 4}">${nodeLabel(id)}</text>
                <text class="relay-node-label" x="${x}" y="${y + 40}">${label}</text>
            </g>`;
        }).join('');
        this.network.innerHTML = `<svg viewBox="0 0 640 300" role="img" aria-label="Saltos da mensagem da GS e confirma\u00e7\u00f5es">
            ${paths}${nodesSvg}
        </svg>`;
    }

    clearData() {
        super.clearData();
        this.events = [];
        this.selectedKey = '';
        this.renderEvents();
    }
}

registerWidgetType('relay', RelayWidget, 'Repasse M3');
export default RelayWidget;
