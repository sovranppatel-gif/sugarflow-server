import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    seq: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

export const Counter = mongoose.model('Counter', counterSchema);

export const getNextSequence = async (counterId, minFloor = 0) => {
  if (minFloor > 0) {
    await Counter.updateOne(
      { _id: counterId, seq: { $lt: minFloor } },
      { $set: { seq: minFloor } },
      { upsert: true }
    ).catch(async () => {
      // Handle race on upsert when document already exists with seq >= minFloor
      await Counter.updateOne(
        { _id: counterId, seq: { $lt: minFloor } },
        { $set: { seq: minFloor } }
      );
    });
  }

  const updated = await Counter.findOneAndUpdate(
    { _id: counterId },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );

  return updated.seq;
};
