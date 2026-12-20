import { HttpError } from './httpError.js';

// Creates a document unless "filter" already matches "max" of them. The second
// count makes the limit hold for simultaneous requests: whichever document is
// saved last sees all the others. At the edge, a burst may be refused although
// one more would have fitted; trying again works.
export async function createWithinLimit(model, document, { filter, max, message }) {
  if ((await model.countDocuments(filter)) >= max) throw new HttpError(409, message);

  const created = await model.create(document);
  if ((await model.countDocuments(filter)) > max) {
    await model.deleteOne({ _id: created._id });
    throw new HttpError(409, message);
  }
  return created;
}
