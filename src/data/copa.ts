import raw from "./copa-espana.json";

export interface PartidoCopa {
  id: number;
  fechaHora: string | null;
  local: string;
  visitante: string;
  esLocal: boolean;
  pabellon: string | null;
  pista: string | null;
  fase: string;
  grupo: string;
  aplazado: boolean;
  jugado: boolean;
  enJuego: boolean;
  setsLocal: number;
  setsVisitante: number;
  parciales: string;
}

export interface TablaCopa {
  fase: string;
  grupo: string;
  filas: { pos: number; equipo: string; esManzanares: boolean; pts: number; pj: number; setsFavor: number; setsContra: number }[];
}

export interface EquipoCopa {
  id: string;
  nombre: string;
  division: string | null;
  partidos: PartidoCopa[];
  clasificaciones: TablaCopa[];
}

export interface Copa {
  actualizado: string;
  sedes: { id: string; nombre: string; equipos: EquipoCopa[] }[];
}

export const copa = raw as Copa;

/** Fecha y hora de Madrid de la última actualización, p. ej. "27 dic, 14:05". */
export function copaActualizadaTexto(): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(copa.actualizado));
}
