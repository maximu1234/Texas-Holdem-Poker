import { handleEquityMessage, type EquityJob, type EquityJobResponse } from "./equity-handler.js";

const scope = globalThis as typeof globalThis & {
  onmessage: ((event: { data: EquityJob }) => void) | null;
  postMessage: (message: EquityJobResponse) => void;
};

scope.onmessage = (event) => {
  scope.postMessage(handleEquityMessage(event.data));
};
