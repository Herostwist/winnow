"""Round 7: the product's definition of an advert (mirror of classes.mjs; see that file).

Evaluation: advert -> hide (MUST HIDE), empty/house -> may, part/not -> stay.
Training the hide decision: advert and empty -> hide (an empty slot may carry its own weight),
house -> may (out of both sets), part/not -> stay."""
EVAL_CLASS = {'advert': 'hide', 'empty': 'may', 'house': 'may', 'part': 'stay', 'not': 'stay'}
TRAIN_CLASS = {'advert': 'hide', 'empty': 'hide', 'house': 'may', 'part': 'stay', 'not': 'stay'}
def class_of(v): return EVAL_CLASS.get(v)
def train_class_of(v): return TRAIN_CLASS.get(v)
