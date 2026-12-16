package tick

// kind is one node kind as data: which form of wish reaches it past gateTarget. A new kind is one row here; Step
// never asks which kind a node is. Read kinds only from ingest (a row's function that reads kinds is an
// initialization cycle).
type kind struct {
	gates []gate // after commonGates; nil: no wish reaches it past gateTarget
}

var kinds = map[string]kind{
	KindButton: {gates: buttonGates},
	KindClock:  {},
	KindState:  {gates: switchGates},
	KindAny:    {},
	KindAll:    {},
	KindWait:   {},
	KindCount:  {},
	KindSource: {gates: sourceGates},
	KindThing:  {},
	KindQueue:  {},
}
