// Демо: A — мелодия + бас, B — вторая мелодия, A+B — стоп
input.onButtonPressed(Button.A, function () {
    polyMusic.playMelody("C5 B A G F E D C", PolyChannel.Melody1, 160, PolyMode.Loop)
    polyMusic.playBass("C - C - G - G -", PolyBassChannel.Bass1, 160, PolyMode.Loop)
})
input.onButtonPressed(Button.B, function () {
    polyMusic.playMelody("E - G - C5 - G -", PolyChannel.Melody2, 160, PolyMode.Loop)
})
input.onButtonPressed(Button.AB, function () {
    polyMusic.stopAll()
})
