!macro NSIS_HOOK_PREINSTALL
  ; Migrate legacy registry key from the previous com.justim.helix identifier
  ; (where NSIS derived MANUFACTURER="justim") so upgrades preserve install path
  ; tracking cleanly under the new publisher.
  Push $R0
  Push $R1
  ReadRegStr $R0 SHCTX "${MANUPRODUCTKEY}" ""
  ${If} $R0 == ""
    ReadRegStr $R1 SHCTX "Software\justim\${PRODUCTNAME}" ""
    ${If} $R1 != ""
      WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" "$R1"
    ${EndIf}
  ${EndIf}
  Pop $R1
  Pop $R0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Remove the legacy manufacturer registry key once the new installation completes.
  DeleteRegKey SHCTX "Software\justim\${PRODUCTNAME}"
  DeleteRegKey /ifempty SHCTX "Software\justim"
!macroend
