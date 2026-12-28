# PedeAí Gestor — Aplicativo Android (APK) & iOS

Aplicativo nativo (Capacitor) dedicado **exclusivamente ao Painel do Restaurante PedeAí**, já conectado ao ambiente de produção (`https://pede-ai-phi.vercel.app/app?mobile_app=1`), com o módulo de **Impressão ocultado automaticamente** no celular.

## Download pronto (GitHub Actions)
A cada atualização na branch `main`, o workflow `.github/workflows/build-mobile-apps.yml` compila automaticamente:
1. **Android (`PedeAi-Gestor-Android-APK`)**: arquivo `.apk` pronto para instalar no celular Android.
2. **iOS (`PedeAi-Gestor-iOS-IPA`)**: pacote `.ipa` (sem assinatura — pronto para instalar via AltStore/Sideloadly ou assinar para TestFlight/App Store).

Acesse a aba **Actions** do repositório no GitHub:
https://github.com/IagoMig/PedeAI/actions/workflows/build-mobile-apps.yml

## Instalação instantânea no iPhone (sem Mac / sem Xcode)
1. Abra o **Safari** no iPhone e acesse: `https://pede-ai-phi.vercel.app/app?mobile_app=1`
2. Toque no botão **Compartilhar** (quadrado com seta para cima)
3. Toque em **Adicionar à Tela de Início**

## Compilar localmente no Mac (Xcode — iOS)
```bash
cd apps/mobile-admin
npm install
npx cap sync ios
npx cap open ios
```
No Xcode, selecione seu Team em **Signing & Capabilities** e clique em **Run** (ou **Product → Archive** para enviar ao TestFlight/App Store).

## Compilar localmente (Android Studio — APK)
```bash
cd apps/mobile-admin
npm install
npx cap sync android
cd android
./gradlew assembleDebug
```
O APK será gerado em `android/app/build/outputs/apk/debug/app-debug.apk`.
