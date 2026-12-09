import { actorFromResolver } from './identity.js';

export function createDatasetResolvers({ datasets }) {
  return {
    datasetList: (request) => datasets.list(actorFromResolver(request)),
    datasetRead: (request) => datasets.read({ ...actorFromResolver(request), id: request.payload?.id }),
    datasetRegister: (request) => datasets.register({ ...actorFromResolver(request), metadata: request.payload?.metadata }),
    datasetNewVersion: (request) => datasets.newVersion({ ...actorFromResolver(request), id: request.payload?.id, metadata: request.payload?.metadata }),
    datasetArchive: (request) => datasets.archive({ ...actorFromResolver(request), id: request.payload?.id }),
  };
}
