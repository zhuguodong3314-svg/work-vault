# Work Vault - Windows Always-on-Top Floating Side Dock (Obsidian Dark + Soft White Day WPF)
# Automatically syncs both shortcuts and uiTheme ('dark' | 'light') from F:\.work-vault\config.json
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

$ConfigPath = 'F:\.work-vault\config.json'

function Load-VaultConfig {
  $res = [PSCustomObject]@{
    uiTheme   = 'dark'
    shortcuts = @(
      [PSCustomObject]@{ label = '进行中的项目'; path = 'F:\01-进行中的项目（2026）'; kind = 'project' },
      [PSCustomObject]@{ label = '专项与大客户项目'; path = 'F:\02-专项与大客户项目'; kind = 'project' },
      [PSCustomObject]@{ label = '最新收到（飞书企微）'; path = 'F:\00-收件箱（飞书与临时文件）\01-最新收到（飞书与企微）'; kind = 'temp' },
      [PSCustomObject]@{ label = '自动分类投放口'; path = 'F:\00-收件箱（飞书与临时文件）\02-保存自动分类投放口'; kind = 'temp' },
      [PSCustomObject]@{ label = '按月临时文件夹'; path = 'F:\00-收件箱（飞书与临时文件）\03-临时保存（按月）'; kind = 'temp' }
    )
  }
  if (Test-Path -LiteralPath $ConfigPath) {
    try {
      $j = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($j.uiTheme -eq 'light') { $res.uiTheme = 'light' }
      if ($j.shortcuts -and $j.shortcuts.Count -gt 0) { $res.shortcuts = @($j.shortcuts) }
    } catch {}
  }
  return $res
}

function Clean-Label([string]$txt) {
  if (-not $txt) { return '' }
  $clean = [System.Text.RegularExpressions.Regex]::Replace($txt, '^[\p{Cs}\u2600-\u27BF\u2B00-\u2BFF\uFE0F★☆\s]+', '').Trim()
  if ($clean) { return $clean } else { return $txt }
}

function Get-DotHex($sc) {
  $s = (([string]$sc.label) + ' ' + ([string]$sc.path)).ToLowerInvariant()
  if ($s.Contains('joby')) { return '#F59E0B' }
  if ($s.Contains('ptc') -or $s.Contains('creo')) { return '#8B5CF6' }
  if ($s.Contains('投放口')) { return '#F97316' }
  if ($s.Contains('临时')) { return '#14B8A6' }
  if ($s.Contains('打印') -or $s.Contains('打样')) { return '#EC4899' }
  if ($s.Contains('报价') -or $s.Contains('供应商')) { return '#F59E0B' }
  if ($sc.kind -eq 'temp') { return '#10B981' }
  if ($sc.kind -eq 'domain') { return '#F59E0B' }
  return '#3B82F6'
}

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="本地资料管家 · 快捷直达"
        FontFamily="Segoe UI Variable Text, Noto Sans SC, HarmonyOS Sans SC"
        TextOptions.TextFormattingMode="Ideal" TextOptions.TextRenderingMode="ClearType"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="False" ResizeMode="NoResize"
        SizeToContent="WidthAndHeight">
  <Window.Resources>
    <Style x:Key="DockItemBtn" TargetType="Button">
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="11,8,11,8"/>
      <Setter Property="Margin" Value="0,0,0,6"/>
      <Setter Property="HorizontalContentAlignment" Value="Left"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}"
                    BorderThickness="{TemplateBinding BorderThickness}"
                    CornerRadius="8" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="{TemplateBinding HorizontalContentAlignment}" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.86"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="PrimaryActionBtn" TargetType="Button">
      <Setter Property="FontWeight" Value="Bold"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="Height" Value="30"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="8">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.88"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="MiniIconBtn" TargetType="Button">
      <Setter Property="Width" Value="22"/>
      <Setter Property="Height" Value="22"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}"
                    BorderThickness="{TemplateBinding BorderThickness}" CornerRadius="6">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.82"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>

  <Border Name="RootBorder" Background="#F5141418" BorderBrush="#2B2B31" BorderThickness="1" CornerRadius="14" Padding="12">
    <Border.Effect>
      <DropShadowEffect Name="RootShadow" BlurRadius="22" ShadowDepth="4" Opacity="0.68" Color="#000000"/>
    </Border.Effect>
    <StackPanel Name="MainPanel" Width="216">
      <DockPanel Name="HeaderBar" Margin="0,0,0,10" Cursor="SizeAll">
        <Button Name="BtnClose" Style="{StaticResource MiniIconBtn}" DockPanel.Dock="Right" Content="×"
                FontSize="13" FontWeight="Bold" ToolTip="关闭悬浮窗"/>
        <Button Name="BtnCollapse" Style="{StaticResource MiniIconBtn}" DockPanel.Dock="Right" Content="—" Margin="0,0,4,0"
                FontSize="11" FontWeight="Bold" ToolTip="折叠/展开"/>
        <Button Name="BtnRefresh" Style="{StaticResource MiniIconBtn}" DockPanel.Dock="Right" Content="↻" Margin="0,0,4,0"
                Foreground="#10B981" FontSize="12" ToolTip="同步最新快捷方式"/>
        <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
          <Ellipse Width="7" Height="7" Fill="#F97316" Margin="0,0,7,0"/>
          <TextBlock Name="TitleTxt" Text="快捷直达" FontWeight="SemiBold" FontSize="13.5" VerticalAlignment="Center"/>
        </StackPanel>
      </DockPanel>
      <Border Name="SepLine" Height="1" Margin="0,0,0,9"/>
      <ScrollViewer Name="ListScroll" MaxHeight="440" VerticalScrollBarVisibility="Auto">
        <StackPanel Name="BtnList"/>
      </ScrollViewer>
      <StackPanel Name="FooterBar" Margin="0,8,0,0">
        <Button Name="BtnOpenWeb" Style="{StaticResource PrimaryActionBtn}" Content="打开资料管家面板" Width="216"/>
      </StackPanel>
    </StackPanel>
  </Border>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$win = [Windows.Markup.XamlReader]::Load($reader)

$RootBorder  = $win.FindName('RootBorder')
$RootShadow  = $win.FindName('RootShadow')
$HeaderBar   = $win.FindName('HeaderBar')
$TitleTxt    = $win.FindName('TitleTxt')
$SepLine     = $win.FindName('SepLine')
$BtnList     = $win.FindName('BtnList')
$ListScroll  = $win.FindName('ListScroll')
$FooterBar   = $win.FindName('FooterBar')
$MainPanel   = $win.FindName('MainPanel')
$BtnClose    = $win.FindName('BtnClose')
$BtnCollapse = $win.FindName('BtnCollapse')
$BtnRefresh  = $win.FindName('BtnRefresh')
$BtnOpenWeb  = $win.FindName('BtnOpenWeb')
$ItemStyle   = $win.Resources['DockItemBtn']
$BrushConv   = [System.Windows.Media.BrushConverter]::new()

# Position at right edge of primary working area
$wa = [System.Windows.SystemParameters]::WorkArea
$win.Left = $wa.Right - 256
$win.Top  = $wa.Top + 110

$script:Collapsed = $false

function To-Brush([string]$hex) { return $BrushConv.ConvertFromString($hex) }

function Populate-Buttons {
  $cfg = Load-VaultConfig
  $isLight = ($cfg.uiTheme -eq 'light')

  if ($isLight) {
    # Soft White Day Mode: calm graphite gray primary button, crisp black primary text, subtle borders
    $RootBorder.Background  = To-Brush '#FAFFFFFF'
    $RootBorder.BorderBrush = To-Brush '#E2E2E8'
    $RootShadow.Opacity     = 0.18
    $TitleTxt.Foreground    = To-Brush '#141417'
    $SepLine.Background     = To-Brush '#EFEFF4'
    $BtnClose.Background    = To-Brush '#F1F1F4'
    $BtnClose.BorderBrush   = To-Brush '#E2E2E8'
    $BtnClose.Foreground    = To-Brush '#767682'
    $BtnCollapse.Background = To-Brush '#F1F1F4'
    $BtnCollapse.BorderBrush= To-Brush '#E2E2E8'
    $BtnCollapse.Foreground = To-Brush '#141417'
    $BtnRefresh.Background  = To-Brush '#F1F1F4'
    $BtnRefresh.BorderBrush = To-Brush '#E2E2E8'
    $BtnOpenWeb.Background  = To-Brush '#52525B'
    $BtnOpenWeb.Foreground  = To-Brush '#FFFFFF'
    $itemBg = '#F6F6F9'; $itemBd = '#E8E8EE'; $itemFg = '#141417'
  } else {
    # Pure Obsidian Dark Mode
    $RootBorder.Background  = To-Brush '#F5141418'
    $RootBorder.BorderBrush = To-Brush '#2B2B31'
    $RootShadow.Opacity     = 0.68
    $TitleTxt.Foreground    = To-Brush '#FAFAFA'
    $SepLine.Background     = To-Brush '#232328'
    $BtnClose.Background    = To-Brush '#1B1B20'
    $BtnClose.BorderBrush   = To-Brush '#28282E'
    $BtnClose.Foreground    = To-Brush '#9A9AA4'
    $BtnCollapse.Background = To-Brush '#1B1B20'
    $BtnCollapse.BorderBrush= To-Brush '#28282E'
    $BtnCollapse.Foreground = To-Brush '#FAFAFA'
    $BtnRefresh.Background  = To-Brush '#1B1B20'
    $BtnRefresh.BorderBrush = To-Brush '#28282E'
    $BtnOpenWeb.Background  = To-Brush '#FFFFFF'
    $BtnOpenWeb.Foreground  = To-Brush '#09090B'
    $itemBg = '#1B1B20'; $itemBd = '#28282E'; $itemFg = '#FAFAFA'
  }

  $BtnList.Children.Clear()
  foreach ($sc in ($cfg.shortcuts | Select-Object -First 8)) {
    $sp = New-Object System.Windows.Controls.StackPanel
    $sp.Orientation = 'Horizontal'

    $dot = New-Object System.Windows.Shapes.Ellipse
    $dot.Width = 7
    $dot.Height = 7
    $dot.Margin = New-Object System.Windows.Thickness(0, 0, 8, 0)
    $dot.VerticalAlignment = 'Center'
    $dot.Fill = To-Brush (Get-DotHex $sc)

    $tb = New-Object System.Windows.Controls.TextBlock
    $tb.Text = (Clean-Label ([string]$sc.label))
    $tb.FontSize = 13
    $tb.FontWeight = 'Medium'
    $tb.Foreground = To-Brush $itemFg
    $tb.TextTrimming = 'CharacterEllipsis'
    $tb.MaxWidth = 176
    $tb.VerticalAlignment = 'Center'

    [void]$sp.Children.Add($dot)
    [void]$sp.Children.Add($tb)

    $b = New-Object System.Windows.Controls.Button
    $b.Style = $ItemStyle
    $b.Background = To-Brush $itemBg
    $b.BorderBrush = To-Brush $itemBd
    $b.Content = $sp
    $b.Tag = [string]$sc.path
    $b.ToolTip = [string]$sc.path
    $b.Add_Click({
      param($sender, $e)
      $p = [string]$sender.Tag
      if ($p -and (Test-Path -LiteralPath $p)) {
        $usedWarm = $false
        try {
          # Use local warm worker via WinHttp (bypassing any system proxy) for instant foreground popup
          $http = New-Object -ComObject WinHttp.WinHttpRequest.5.1
          $http.SetProxy(1)
          $http.SetTimeouts(200, 200, 200, 500)
          $http.Open('POST', 'http://127.0.0.1:3789/api/open', $false)
          $http.SetRequestHeader('Content-Type', 'application/json; charset=utf-8')
          $body = (@{ path = $p } | ConvertTo-Json -Compress)
          $http.Send([System.Text.Encoding]::UTF8.GetBytes($body))
          if ($http.Status -eq 200) { $usedWarm = $true }
        } catch {}
        if (-not $usedWarm) {
          Start-Process explorer.exe -WindowStyle Normal -ArgumentList ('"' + $p + '"')
        }
      } else {
        [System.Windows.MessageBox]::Show("目录不存在：$p", "本地资料管家")
      }
    })
    [void]$BtnList.Children.Add($b)
  }
}

Populate-Buttons

# Drag window by header
$HeaderBar.Add_MouseLeftButtonDown({ $win.DragMove() })

# Collapse/expand toggle
$BtnCollapse.Add_Click({
  $script:Collapsed = -not $script:Collapsed
  if ($script:Collapsed) {
    $ListScroll.Visibility = 'Collapsed'
    $FooterBar.Visibility = 'Collapsed'
    $MainPanel.Width = 152
    $BtnCollapse.Content = '＋'
  } else {
    $ListScroll.Visibility = 'Visible'
    $FooterBar.Visibility = 'Visible'
    $MainPanel.Width = 216
    $BtnCollapse.Content = '—'
  }
})

$BtnRefresh.Add_Click({ Populate-Buttons })
$BtnClose.Add_Click({ $win.Close() })
$BtnOpenWeb.Add_Click({ Start-Process 'http://127.0.0.1:3789' })

# Auto-refresh shortcuts & dark/light theme if config.json changed
$script:LastMtime = if (Test-Path -LiteralPath $ConfigPath) { (Get-Item -LiteralPath $ConfigPath).LastWriteTimeUtc } else { [datetime]::MinValue }
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(4)
$timer.Add_Tick({
  if (Test-Path -LiteralPath $ConfigPath) {
    $mt = (Get-Item -LiteralPath $ConfigPath).LastWriteTimeUtc
    if ($mt -ne $script:LastMtime) {
      $script:LastMtime = $mt
      Populate-Buttons
    }
  }
})
$timer.Start()

[void]$win.ShowDialog()
